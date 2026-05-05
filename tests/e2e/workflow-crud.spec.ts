import { test, expect } from '@playwright/test';

const BASE = 'http://localhost:3000';
const API = 'http://localhost:3001/api';

test.describe('CineFlow Workflow CRUD E2E', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(`${BASE}/projects`);
    await page.waitForLoadState('networkidle');
  });

  test('1. Backend health check', async ({ request }) => {
    const res = await request.get(`${API}/health`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('ok');
  });

  test('2. Create project', async ({ request, page }) => {
    // Create via API (bypass UI)
    const res = await request.post(`${API}/projects`, {
      data: { name: 'E2E Test Project' },
    });
    expect(res.status()).toBe(201);
    const body = await res.json();
    expect(body.success).toBe(true);
    const projectId = body.data.id;

    // Verify it appears on the projects page
    await page.reload();
    await expect(page.locator(`text=E2E Test Project`)).toBeVisible();

    // Cleanup
    return projectId; // passed to next test if needed
  });

  test('3. Create workflow', async ({ request }) => {
    // First get a project to attach to
    const listRes = await request.get(`${API}/projects`);
    const listBody = await listRes.json();
    const projectId = listBody.data[0]?.id;
    if (!projectId) {
      test.skip(true, 'No project found');
      return;
    }

    const res = await request.post(`${API}/projects/${projectId}/workflows`, {
      data: { name: 'E2E Test Workflow' },
    });
    expect(res.status()).toBe(201);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.name).toBe('E2E Test Workflow');
  });

  test('4. Save workflow with nodes and edges', async ({ request }) => {
    // Get workflow
    const listRes = await request.get(`${API}/projects`);
    const listBody = await listRes.json();
    const projectId = listBody.data[0]?.id;
    const wfRes = await request.get(`${API}/projects/${projectId}/workflows`);
    const wfBody = await wfRes.json();
    const workflowId = wfBody.data[0]?.id;
    if (!workflowId) {
      test.skip(true, 'No workflow found');
      return;
    }

    // Save with nodes + edges
    const res = await request.put(`${API}/workflows/${workflowId}`, {
      data: {
        nodes: [
          { nodeKey: 'node_s', type: 'script', label: 'Script Input', positionX: 100, positionY: 200, params: {} },
          { nodeKey: 'node_i', type: 'image_gen', label: 'Image Gen', positionX: 400, positionY: 200, params: { model: 'flux-1.1-pro', prompt: 'test', width: 1024, height: 1024 } },
          { nodeKey: 'node_v', type: 'video_gen', label: 'Video Gen', positionX: 700, positionY: 200, params: { model: 'runway-gen3', duration: 4 } },
        ],
        edges: [
          { sourceNodeKey: 'node_s', sourcePortId: 'script_out', targetNodeKey: 'node_i', targetPortId: 'script_in' },
          { sourceNodeKey: 'node_i', sourcePortId: 'image_out', targetNodeKey: 'node_v', targetPortId: 'image_in' },
        ],
      },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);

    // Verify reload
    const getRes = await request.get(`${API}/workflows/${workflowId}`);
    const getBody = await getRes.json();
    expect(getBody.data.nodes.length).toBe(3);
    expect(getBody.data.edges.length).toBe(2);
  });
});
