'use client';

import { type NodeProps } from '@xyflow/react';
import { Users } from 'lucide-react';
import { BaseNode } from './base-node';
import type { WorkflowNodeData } from '../../types/nodes';

export function CharacterConfigNode(nodeProps: NodeProps) {
  const data = nodeProps.data as WorkflowNodeData;
  const params = data.params ?? {};
  const model = (params.model as string) ?? 'gpt-4o';
  const temperature = (params.temperature as number) ?? 0.5;

  return (
    <BaseNode nodeProps={nodeProps} icon={<Users className="h-4 w-4" />}>
      <div className="flex flex-col gap-1.5 text-xs text-neutral-400">
        <div className="flex items-center justify-between">
          <span>Model</span>
          <span className="font-mono text-neutral-300">{model}</span>
        </div>
        <div className="flex items-center justify-between">
          <span>Temperature</span>
          <span className="font-mono text-neutral-300">
            {temperature.toFixed(1)}
          </span>
        </div>
        {data.outputs.length > 0 && (
          <div className="mt-1 border-t border-neutral-800 pt-1 text-[10px] uppercase tracking-wider text-neutral-500">
            Output: Character
          </div>
        )}
      </div>
    </BaseNode>
  );
}
