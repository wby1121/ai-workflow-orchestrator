'use client';

import { type NodeProps } from '@xyflow/react';
import { useTranslation } from 'react-i18next';
import { FileText } from 'lucide-react';
import { BaseNode } from './base-node';
import type { WorkflowNodeData } from '../../types/nodes';

export function ScriptInputNode(nodeProps: NodeProps) {
  const { t } = useTranslation();
  const data = nodeProps.data as WorkflowNodeData;
  const params = data.params ?? {};
  const shotCount = Array.isArray(params.shots) ? params.shots.length : (params.shots as number) ?? 3;
  const model = (params.model as string) ?? 'gpt-4o';

  return (
    <BaseNode nodeProps={nodeProps} icon={<FileText className="h-4 w-4" />}>
      <div className="flex flex-col gap-1.5 text-xs text-neutral-400">
        <div className="flex items-center justify-between">
          <span>{t("editor.properties.model")}</span>
          <span className="font-mono text-neutral-300">{model}</span>
        </div>
        <div className="flex items-center justify-between">
          <span>{t("editor.properties.shots")}</span>
          <span className="font-medium text-neutral-300">{shotCount}</span>
        </div>
        {data.outputs.length > 0 && (
          <div className="mt-1 border-t border-neutral-800 pt-1 text-[10px] uppercase tracking-wider text-neutral-500">
            {t("node.types.script")}
          </div>
        )}
      </div>
    </BaseNode>
  );
}
