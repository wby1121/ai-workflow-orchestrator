'use client';

import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { FileText, Image, Video, Shield, Users, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { NODE_TYPE_META } from '../types/nodes';

// ─── Categories ──────────────────────────────────────────────────────────────

const CATEGORIES: Record<string, string[]> = {
  Input: ['script', 'character', 'scene'],
  Generate: ['image_gen', 'video_gen'],
  Control: ['consistency'],
};

// ─── Icon map ─────────────────────────────────────────────────────────────────

const NODE_ICONS: Record<string, LucideIcon> = {
  script: FileText,
  image_gen: Image,
  video_gen: Video,
  consistency: Shield,
  character: Users,
  scene: FileText,
};

// ─── Category colour accent ───────────────────────────────────────────────────

const CATEGORY_COLORS: Record<string, string> = {
  Input: 'border-l-indigo-500',
  Generate: 'border-l-emerald-500',
  Control: 'border-l-amber-500',
};

// ─── Component ────────────────────────────────────────────────────────────────

export function NodePalette() {
  const { t } = useTranslation();

  const onDragStart = useCallback(
    (event: React.DragEvent<HTMLDivElement>, nodeType: string) => {
      event.dataTransfer.setData('application/reactflow', nodeType);
      event.dataTransfer.effectAllowed = 'move';
    },
    [],
  );

  const categoryLabel = (key: string): string => {
    const map: Record<string, string> = {
      Input: t('editor.palette.categories.input'),
      Generate: t('editor.palette.categories.generate'),
      Control: t('editor.palette.categories.control'),
    };
    return map[key] ?? key;
  };

  return (
    <div className="flex h-full flex-col overflow-y-auto border-r border-neutral-800 bg-neutral-950">
      {/* Header */}
      <div className="border-b border-neutral-800 px-4 py-3">
        <h2 className="text-sm font-semibold text-neutral-200">{t('editor.palette.title')}</h2>
        <p className="text-[10px] text-neutral-500">
          {t('editor.palette.subtitle')}
        </p>
      </div>

      {/* Category groups */}
      <div className="flex-1 space-y-4 p-3">
        {Object.entries(CATEGORIES).map(([category, nodeTypes]) => (
          <div key={category}>
            {/* Category header */}
            <h3 className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
              {categoryLabel(category)}
            </h3>

            {/* Node cards */}
            <div className="space-y-1.5">
              {nodeTypes.map((nodeType) => {
                const meta = NODE_TYPE_META[nodeType];
                const Icon = NODE_ICONS[nodeType];
                const borderColor = CATEGORY_COLORS[category] ?? 'border-l-neutral-500';

                if (!meta) return null;

                // Look up translated label/description from i18n
                const labelKey = `node.types.${nodeType}`;
                const descKey = `node.descriptions.${nodeType}`;
                const label = t(labelKey, { defaultValue: meta.label });
                const description = t(descKey, { defaultValue: meta.description });

                return (
                  <div
                    key={nodeType}
                    draggable
                    onDragStart={(e) => onDragStart(e, nodeType)}
                    className={cn(
                      'flex cursor-grab items-center gap-2.5 rounded-lg border border-neutral-800',
                      'border-l-2 bg-neutral-900 px-3 py-2',
                      'transition-colors hover:bg-neutral-800 active:cursor-grabbing',
                      borderColor,
                    )}
                  >
                    {/* Icon */}
                    {Icon && (
                      <Icon className="h-4 w-4 shrink-0 text-neutral-400" />
                    )}

                    {/* Label + description */}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-neutral-200">
                        {label}
                      </p>
                      <p className="truncate text-[10px] text-neutral-500">
                        {description}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
