import { IsString, IsOptional, MinLength } from 'class-validator';

export class UpdateWorkflowDto {
  @IsString()
  @MinLength(1)
  @IsOptional()
  name?: string;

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
    sourceNodeKey: string;
    sourcePortId: string;
    targetNodeKey: string;
    targetPortId: string;
    label?: string;
  }>;
}
