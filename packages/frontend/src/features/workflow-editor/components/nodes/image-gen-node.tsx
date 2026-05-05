'use client';

import { type NodeProps } from '@xyflow/react';
import { Image } from 'lucide-react';
import { BaseNode } from './base-node';
import type { WorkflowNodeData } from '../../types/nodes';
import { useExecutionStore } from '../../store/execution-store';

export function ImageGenNode(nodeProps: NodeProps) {
  const data = nodeProps.data as WorkflowNodeData;
  const { id } = nodeProps;
  const params = data.params ?? {};
  const model = (params.model as string) ?? 'stable-diffusion-xl';
  const width = (params.width as number) ?? 1024;
  const height = (params.height as number) ?? 1024;

  // Check for preview image from execution
  const previewUrl = useExecutionStore((s) => s.nodePreviews[id]);

  return (
    <BaseNode nodeProps={nodeProps} icon={<Image className="h-4 w-4" />}>
      <div className="flex flex-col gap-1.5 text-xs text-neutral-400">
        <div className="flex items-center justify-between">
          <span>Model</span>
          <span className="truncate font-mono text-neutral-300 max-w-[120px]">
            {model}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span>Resolution</span>
          <span className="font-mono text-neutral-300">
            {width}&times;{height}
          </span>
        </div>

        {/* Preview thumbnail when available */}
        {previewUrl && (
          <div className="mt-1.5 overflow-hidden rounded border border-neutral-700">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={previewUrl}
              alt="Generation preview"
              className="h-auto w-full object-cover"
            />
          </div>
        )}
      </div>
    </BaseNode>
  );
}
