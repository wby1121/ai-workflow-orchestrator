'use client';

import { type NodeProps } from '@xyflow/react';
import { Shield } from 'lucide-react';
import { BaseNode } from './base-node';
import type { WorkflowNodeData } from '../../types/nodes';

export function ConsistencyConfigNode(nodeProps: NodeProps) {
  const data = nodeProps.data as WorkflowNodeData;
  const params = data.params ?? {};
  const strategy = (params.strategy as string) ?? 'ip-adapter';
  const ipAdapterWeight = (params.ipAdapterWeight as number) ?? 0.6;
  const faceConsistency = (params.faceConsistency as boolean) ?? true;

  const strategyLabel =
    strategy === 'ip-adapter'
      ? 'IP-Adapter'
      : strategy === 'controlnet'
        ? 'ControlNet'
        : 'Face Swap';

  return (
    <BaseNode nodeProps={nodeProps} icon={<Shield className="h-4 w-4" />}>
      <div className="flex flex-col gap-1.5 text-xs text-neutral-400">
        <div className="flex items-center justify-between">
          <span>Strategy</span>
          <span className="font-medium text-neutral-300">{strategyLabel}</span>
        </div>
        <div className="flex items-center justify-between">
          <span>Weight</span>
          <span className="font-mono text-neutral-300">
            {ipAdapterWeight.toFixed(2)}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span>Face Match</span>
          <span
            className={
              faceConsistency ? 'text-emerald-400' : 'text-neutral-500'
            }
          >
            {faceConsistency ? 'On' : 'Off'}
          </span>
        </div>
        {data.outputs.length > 0 && (
          <div className="mt-1 border-t border-neutral-800 pt-1 text-[10px] uppercase tracking-wider text-neutral-500">
            Output: Consistency
          </div>
        )}
      </div>
    </BaseNode>
  );
}
