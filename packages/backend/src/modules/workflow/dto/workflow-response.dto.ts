export class WorkflowNodeResponse {
  id: string;
  workflowId: string;
  nodeKey: string;
  type: string;
  label: string;
  positionX: number;
  positionY: number;
  params: Record<string, unknown>;
  inputPorts: Array<{ id: string; label: string; type: string }>;
  outputPorts: Array<{ id: string; label: string; type: string }>;
  createdAt: Date;
  updatedAt: Date;
}

export class WorkflowEdgeResponse {
  id: string;
  workflowId: string;
  sourceNodeId: string;
  sourcePortId: string;
  targetNodeId: string;
  targetPortId: string;
  label: string | null;
  createdAt: Date;
}

export class WorkflowResponse {
  id: string;
  projectId: string;
  name: string;
  description: string | null;
  currentVersion: number;
  createdAt: Date;
  updatedAt: Date;
  nodes?: WorkflowNodeResponse[];
  edges?: WorkflowEdgeResponse[];
}
