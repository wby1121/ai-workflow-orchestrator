import { IsString, IsUUID, IsOptional, MinLength } from 'class-validator';

export class CreateWorkflowDto {
  @IsString()
  @MinLength(1)
  name: string;

  @IsUUID()
  @IsOptional()
  projectId?: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsOptional()
  nodes?: Array<{
    nodeKey: string;
    type: string;
    label: string;
    positionX?: number;
    positionY?: number;
    params?: Record<string, unknown>;
    inputPorts?: Array<{ id: string; label: string; type: string }>;
    outputPorts?: Array<{ id: string; label: string; type: string }>;
  }>;

  @IsOptional()
  edges?: Array<{
    sourceNodeId?: string;
    sourceNodeKey: string;
    sourcePortId: string;
    targetNodeId?: string;
    targetNodeKey: string;
    targetPortId: string;
    label?: string;
  }>;
}
