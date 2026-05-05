'use client';

import { type NodeProps } from '@xyflow/react';
import { Video } from 'lucide-react';
import { BaseNode } from './base-node';
import type { WorkflowNodeData } from '../../types/nodes';
import { useExecutionStore } from '../../store/execution-store';

export function VideoGenNode(nodeProps: NodeProps) {
  const data = nodeProps.data as WorkflowNodeData;
  const { id } = nodeProps;
  const params = data.params ?? {};
  const duration = (params.duration as number) ?? 5;
  const framesPerClip = (params.framesPerClip as number) ?? 25;
  const fps = (params.fps as number) ?? 24;
  const model = (params.model as string) ?? 'stable-video-diffusion';

  // Check for preview from execution
  const previewUrl = useExecutionStore((s) => s.nodePreviews[id]);

  return (
    <BaseNode nodeProps={nodeProps} icon={<Video className="h-4 w-4" />}>
      <div className="flex flex-col gap-1.5 text-xs text-neutral-400">
        <div className="flex items-center justify-between">
          <span>Model</span>
          <span className="truncate font-mono text-neutral-300 max-w-[120px]">
            {model}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span>Duration</span>
          <span className="font-mono text-neutral-300">{duration}s</span>
        </div>
        <div className="flex items-center justify-between">
          <span>FPS</span>
          <span className="font-mono text-neutral-300">{fps}</span>
        </div>
        <div className="flex items-center justify-between">
          <span>Frames</span>
          <span className="font-mono text-neutral-300">{framesPerClip}</span>
        </div>

        {/* Preview placeholder when available */}
        {previewUrl && (
          <div className="mt-1.5 overflow-hidden rounded border border-neutral-700">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={previewUrl}
              alt="Video preview"
              className="h-auto w-full object-cover"
            />
          </div>
        )}
      </div>
    </BaseNode>
  );
}
