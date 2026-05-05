# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: workflow-crud.spec.ts >> CineFlow Workflow CRUD E2E >> 4. Save workflow with nodes and edges
- Location: tests/e2e/workflow-crud.spec.ts:56:7

# Error details

```
Error: page.goto: net::ERR_CONNECTION_REFUSED at http://localhost:3000/projects
Call log:
  - navigating to "http://localhost:3000/projects", waiting until "load"

```

# Test source

```ts
  1  | import { test, expect } from '@playwright/test';
  2  | 
  3  | const BASE = 'http://localhost:3000';
  4  | const API = 'http://localhost:3001/api';
  5  | 
  6  | test.describe('CineFlow Workflow CRUD E2E', () => {
  7  |   test.beforeEach(async ({ page }) => {
> 8  |     await page.goto(`${BASE}/projects`);
     |                ^ Error: page.goto: net::ERR_CONNECTION_REFUSED at http://localhost:3000/projects
  9  |     await page.waitForLoadState('networkidle');
  10 |   });
  11 | 
  12 |   test('1. Backend health check', async ({ request }) => {
  13 |     const res = await request.get(`${API}/health`);
  14 |     expect(res.status()).toBe(200);
  15 |     const body = await res.json();
  16 |     expect(body.status).toBe('ok');
  17 |   });
  18 | 
  19 |   test('2. Create project', async ({ request, page }) => {
  20 |     // Create via API (bypass UI)
  21 |     const res = await request.post(`${API}/projects`, {
  22 |       data: { name: 'E2E Test Project' },
  23 |     });
  24 |     expect(res.status()).toBe(201);
  25 |     const body = await res.json();
  26 |     expect(body.success).toBe(true);
  27 |     const projectId = body.data.id;
  28 | 
  29 |     // Verify it appears on the projects page
  30 |     await page.reload();
  31 |     await expect(page.locator(`text=E2E Test Project`)).toBeVisible();
  32 | 
  33 |     // Cleanup
  34 |     return projectId; // passed to next test if needed
  35 |   });
  36 | 
  37 |   test('3. Create workflow', async ({ request }) => {
  38 |     // First get a project to attach to
  39 |     const listRes = await request.get(`${API}/projects`);
  40 |     const listBody = await listRes.json();
  41 |     const projectId = listBody.data[0]?.id;
  42 |     if (!projectId) {
  43 |       test.skip(true, 'No project found');
  44 |       return;
  45 |     }
  46 | 
  47 |     const res = await request.post(`${API}/projects/${projectId}/workflows`, {
  48 |       data: { name: 'E2E Test Workflow' },
  49 |     });
  50 |     expect(res.status()).toBe(201);
  51 |     const body = await res.json();
  52 |     expect(body.success).toBe(true);
  53 |     expect(body.data.name).toBe('E2E Test Workflow');
  54 |   });
  55 | 
  56 |   test('4. Save workflow with nodes and edges', async ({ request }) => {
  57 |     // Get workflow
  58 |     const listRes = await request.get(`${API}/projects`);
  59 |     const listBody = await listRes.json();
  60 |     const projectId = listBody.data[0]?.id;
  61 |     const wfRes = await request.get(`${API}/projects/${projectId}/workflows`);
  62 |     const wfBody = await wfRes.json();
  63 |     const workflowId = wfBody.data[0]?.id;
  64 |     if (!workflowId) {
  65 |       test.skip(true, 'No workflow found');
  66 |       return;
  67 |     }
  68 | 
  69 |     // Save with nodes + edges
  70 |     const res = await request.put(`${API}/workflows/${workflowId}`, {
  71 |       data: {
  72 |         nodes: [
  73 |           { nodeKey: 'node_s', type: 'script', label: 'Script Input', positionX: 100, positionY: 200, params: {} },
  74 |           { nodeKey: 'node_i', type: 'image_gen', label: 'Image Gen', positionX: 400, positionY: 200, params: { model: 'flux-1.1-pro', prompt: 'test', width: 1024, height: 1024 } },
  75 |           { nodeKey: 'node_v', type: 'video_gen', label: 'Video Gen', positionX: 700, positionY: 200, params: { model: 'runway-gen3', duration: 4 } },
  76 |         ],
  77 |         edges: [
  78 |           { sourceNodeKey: 'node_s', sourcePortId: 'script_out', targetNodeKey: 'node_i', targetPortId: 'script_in' },
  79 |           { sourceNodeKey: 'node_i', sourcePortId: 'image_out', targetNodeKey: 'node_v', targetPortId: 'image_in' },
  80 |         ],
  81 |       },
  82 |     });
  83 |     expect(res.status()).toBe(200);
  84 |     const body = await res.json();
  85 |     expect(body.success).toBe(true);
  86 | 
  87 |     // Verify reload
  88 |     const getRes = await request.get(`${API}/workflows/${workflowId}`);
  89 |     const getBody = await getRes.json();
  90 |     expect(getBody.data.nodes.length).toBe(3);
  91 |     expect(getBody.data.edges.length).toBe(2);
  92 |   });
  93 | });
  94 | 
```