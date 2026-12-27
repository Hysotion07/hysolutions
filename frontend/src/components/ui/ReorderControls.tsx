import React, { useCallback, useState } from 'react';
import { Icon } from './Icon';

export function reorderArray<T>(list: T[], fromIndex: number, toIndex: number): T[] {
  if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || fromIndex >= list.length || toIndex >= list.length) {
    return list;
  }
  const next = list.slice();
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function useDragReorder<T extends { id: string }>(
  items: T[],
  setItems: React.Dispatch<React.SetStateAction<T[]>>,
  onPersist: (orderedItems: T[]) => Promise<void>
) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [savingOrder, setSavingOrder] = useState(false);

  const commitOrder = useCallback(
    async (previous: T[], next: T[]) => {
      setItems(next);
      setSavingOrder(true);
      try {
        await onPersist(next);
      } catch {
        setItems(previous);
      } finally {
        setSavingOrder(false);
      }
    },
    [setItems, onPersist]
  );

  const moveItem = useCallback(
    (index: number, delta: number) => {
      if (savingOrder) return;
      const targetIndex = index + delta;
      if (targetIndex < 0 || targetIndex >= items.length) return;
      const next = reorderArray(items, index, targetIndex);
      void commitOrder(items, next);
    },
    [items, savingOrder, commitOrder]
  );

  const getDragProps = useCallback(
    (item: T, index: number) => ({
      draggable: !savingOrder && items.length > 1,
      onDragStart: (e: React.DragEvent) => {
        setDraggingId(item.id);
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', item.id);
      },
      onDragOver: (e: React.DragEvent) => {
        if (!draggingId || draggingId === item.id) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        if (dragOverId !== item.id) setDragOverId(item.id);
      },
      onDragLeave: (e: React.DragEvent) => {
        const related = e.relatedTarget as Node | null;
        if (related && e.currentTarget.contains(related)) return;
        if (dragOverId === item.id) setDragOverId(null);
      },
      onDrop: (e: React.DragEvent) => {
        e.preventDefault();
        const sourceId = draggingId || e.dataTransfer.getData('text/plain');
        setDraggingId(null);
        setDragOverId(null);
        if (!sourceId || sourceId === item.id || savingOrder) return;
        const fromIndex = items.findIndex((x) => x.id === sourceId);
        if (fromIndex === -1 || fromIndex === index) return;
        const next = reorderArray(items, fromIndex, index);
        void commitOrder(items, next);
      },
      onDragEnd: () => {
        setDraggingId(null);
        setDragOverId(null);
      },
    }),
    [items, draggingId, dragOverId, savingOrder, commitOrder]
  );

  const getDragClassName = useCallback(
    (id: string) =>
      `drag-item${draggingId === id ? ' is-dragging' : ''}${dragOverId === id ? ' is-drag-over' : ''}`,
    [draggingId, dragOverId]
  );

  return {
    draggingId,
    dragOverId,
    savingOrder,
    moveItem,
    getDragProps,
    getDragClassName,
  };
}

export function DragGripIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true" className="drag-grip">
      <circle cx="4" cy="3" r="1.25" />
      <circle cx="10" cy="3" r="1.25" />
      <circle cx="4" cy="7" r="1.25" />
      <circle cx="10" cy="7" r="1.25" />
      <circle cx="4" cy="11" r="1.25" />
      <circle cx="10" cy="11" r="1.25" />
    </svg>
  );
}

export function ReorderControls({
  label,
  index,
  total,
  disabled = false,
  onMove,
}: {
  label: string;
  index: number;
  total: number;
  disabled?: boolean;
  onMove: (delta: number) => void;
}) {
  return (
    <div className="reorder-controls">
      <span className="drag-handle" title="Drag to reorder" aria-hidden="true">
        <DragGripIcon />
      </span>
      <span className="reorder-pos" aria-label={`Position ${index + 1} of ${total}`}>
        {index + 1}
      </span>
      <div className="reorder-btns">
        <button
          type="button"
          className="reorder-btn"
          aria-label={`Move ${label} up`}
          title="Move up"
          disabled={disabled || index === 0}
          onClick={(e) => {
            e.stopPropagation();
            onMove(-1);
          }}
        >
          <Icon name="expand_less" size={14} />
        </button>
        <button
          type="button"
          className="reorder-btn"
          aria-label={`Move ${label} down`}
          title="Move down"
          disabled={disabled || index === total - 1}
          onClick={(e) => {
            e.stopPropagation();
            onMove(1);
          }}
        >
          <Icon name="expand_more" size={14} />
        </button>
      </div>
    </div>
  );
}
