import { PrismaClient } from '@prisma/client';

// Prisma auto-loads DATABASE_URL from .env (configured in schema.prisma datasource block)

const prisma = new PrismaClient({
  datasources: {
    db: {
      url: process.env.DATABASE_URL,
    },
  },
});

async function main() {
  console.log('Seeding database...');

  // ── 1. Create a test organization ──
  const organization = await prisma.organization.upsert({
    where: { slug: 'cineflow-seed-org' },
    update: {},
    create: {
      name: 'CineFlow Seed Organization',
      slug: 'cineflow-seed-org',
      plan: 'pro',
      settings: {
        maxProjects: 50,
        maxMembers: 10,
        featureFlags: {
          advancedConsistency: true,
          batchGeneration: true,
          apiAccess: true,
        },
      },
    },
  });
  console.log(`  Created organization: ${organization.name} (${organization.id})`);

  // ── 2. Create a test user ──
  const user = await prisma.user.upsert({
    where: { email: 'seed@cineflow.dev' },
    update: {},
    create: {
      email: 'seed@cineflow.dev',
      name: 'CineFlow Seed User',
      defaultOrgId: organization.id,
      preferences: {
        language: 'en',
        theme: 'dark',
        defaultModel: 'flux-1.1-pro',
      },
      encryptedApiKeys: {},
    },
  });
  console.log(`  Created user: ${user.name} (${user.id})`);

  // ── 3. Add user as organization member ──
  await prisma.organizationMember.upsert({
    where: {
      organizationId_userId: {
        organizationId: organization.id,
        userId: user.id,
      },
    },
    update: {},
    create: {
      organizationId: organization.id,
      userId: user.id,
      role: 'owner',
    },
  });
  console.log(`  Added user as organization member`);

  // ── 4. Create a test project ──
  const project = await prisma.project.upsert({
    where: {
      id: '00000000-0000-0000-0000-000000000001',
    },
    update: {},
    create: {
      id: '00000000-0000-0000-0000-000000000001',
      organizationId: organization.id,
      ownerId: user.id,
      name: 'CineFlow Demo Project',
      description: 'A demo project showcasing the CineFlow AI video generation pipeline',
      status: 'active',
    },
  });
  console.log(`  Created project: ${project.name} (${project.id})`);

  // Add user as project member
  await prisma.projectMember.upsert({
    where: {
      projectId_userId: {
        projectId: project.id,
        userId: user.id,
      },
    },
    update: {},
    create: {
      projectId: project.id,
      userId: user.id,
      role: 'owner',
    },
  });
  console.log(`  Added user as project member`);

  // ── 5. Create a test workflow with nodes and edges ──
  const workflow = await prisma.workflow.upsert({
    where: {
      id: '00000000-0000-0000-0000-000000000010',
    },
    update: {},
    create: {
      id: '00000000-0000-0000-0000-000000000010',
      projectId: project.id,
      name: 'Demo Video Generation Pipeline',
      description: 'A three-node pipeline: script input -> image generation -> video generation',
      currentVersion: 1,
    },
  });
  console.log(`  Created workflow: ${workflow.name} (${workflow.id})`);

  // Create nodes
  const scriptInputNode = await prisma.workflowNode.upsert({
    where: {
      id: '00000000-0000-0000-0000-000000000011',
    },
    update: {},
    create: {
      id: '00000000-0000-0000-0000-000000000011',
      workflowId: workflow.id,
      nodeKey: 'script_input',
      type: 'script_input',
      label: 'Script Input',
      positionX: 100,
      positionY: 300,
      params: {
        script: 'A cinematic scene of a futuristic city at night with flying vehicles.',
        genre: 'sci-fi',
        tone: 'cinematic',
      },
      inputPorts: [],
      outputPorts: [
        { id: 'script-output', label: 'Script Output', type: 'script' },
      ],
    },
  });
  console.log(`  Created node: ${scriptInputNode.label} (${scriptInputNode.id})`);

  const imageGenNode = await prisma.workflowNode.upsert({
    where: {
      id: '00000000-0000-0000-0000-000000000012',
    },
    update: {},
    create: {
      id: '00000000-0000-0000-0000-000000000012',
      workflowId: workflow.id,
      nodeKey: 'image_gen',
      type: 'image_gen',
      label: 'Image Generation',
      positionX: 450,
      positionY: 300,
      params: {
        model: 'flux-1.1-pro',
        width: 1280,
        height: 720,
        steps: 28,
        cfgScale: 7.5,
      },
      inputPorts: [
        { id: 'prompt-input', label: 'Prompt Input', type: 'script' },
      ],
      outputPorts: [
        { id: 'image-output', label: 'Generated Image', type: 'image' },
      ],
    },
  });
  console.log(`  Created node: ${imageGenNode.label} (${imageGenNode.id})`);

  const videoGenNode = await prisma.workflowNode.upsert({
    where: {
      id: '00000000-0000-0000-0000-000000000013',
    },
    update: {},
    create: {
      id: '00000000-0000-0000-0000-000000000013',
      workflowId: workflow.id,
      nodeKey: 'video_gen',
      type: 'video_gen',
      label: 'Video Generation',
      positionX: 800,
      positionY: 300,
      params: {
        model: 'runway-gen3',
        duration: 5,
        motionScale: 2.0,
      },
      inputPorts: [
        { id: 'image-input', label: 'Input Image', type: 'image' },
      ],
      outputPorts: [
        { id: 'video-output', label: 'Generated Video', type: 'video' },
      ],
    },
  });
  console.log(`  Created node: ${videoGenNode.label} (${videoGenNode.id})`);

  // Create edges
  const edge1 = await prisma.workflowEdge.upsert({
    where: {
      id: '00000000-0000-0000-0000-000000000021',
    },
    update: {},
    create: {
      id: '00000000-0000-0000-0000-000000000021',
      workflowId: workflow.id,
      sourceNodeId: scriptInputNode.id,
      sourcePortId: 'script-output',
      targetNodeId: imageGenNode.id,
      targetPortId: 'prompt-input',
      label: 'Script to Image Prompt',
    },
  });
  console.log(`  Created edge: ${edge1.id} (script_input -> image_gen)`);

  const edge2 = await prisma.workflowEdge.upsert({
    where: {
      id: '00000000-0000-0000-0000-000000000022',
    },
    update: {},
    create: {
      id: '00000000-0000-0000-0000-000000000022',
      workflowId: workflow.id,
      sourceNodeId: imageGenNode.id,
      sourcePortId: 'image-output',
      targetNodeId: videoGenNode.id,
      targetPortId: 'image-input',
      label: 'Generated Image to Video Input',
    },
  });
  console.log(`  Created edge: ${edge2.id} (image_gen -> video_gen)`);

  // ── 6. Create a test prompt template ──
  const promptTemplate = await prisma.promptTemplate.upsert({
    where: {
      id: '00000000-0000-0000-0000-000000000031',
    },
    update: {},
    create: {
      id: '00000000-0000-0000-0000-000000000031',
      projectId: project.id,
      name: 'Cinematic Scene Description',
      category: 'scene',
      template: 'A {{style}} scene of {{subject}}, {{atmosphere}}, {{camera_angle}}, {{lighting}}',
      negativeTemplate: 'blurry, low quality, distorted face, bad anatomy, extra limbs',
      variables: [
        { name: 'style', type: 'text', label: 'Visual Style' },
        { name: 'subject', type: 'text', label: 'Subject Description' },
        { name: 'atmosphere', type: 'text', label: 'Atmosphere/Mood' },
        { name: 'camera_angle', type: 'text', label: 'Camera Angle' },
        { name: 'lighting', type: 'text', label: 'Lighting' },
      ],
      tags: ['cinematic', 'scene', 'sci-fi'],
      createdBy: user.id,
    },
  });
  console.log(`  Created prompt template: ${promptTemplate.name} (${promptTemplate.id})`);

  console.log('\nSeed complete!');
  console.log('Summary:');
  console.log(`  - 1 organization`);
  console.log(`  - 1 user`);
  console.log(`  - 1 project`);
  console.log(`  - 1 workflow with 3 nodes and 2 edges`);
  console.log(`  - 1 prompt template`);
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (e) => {
    console.error('Seed failed:', e);
    await prisma.$disconnect();
    process.exit(1);
  });
