import type { Comparison, PanelState, ViewState } from './api';
import { moveRailItem, type RailDragItem, type RailPlacement } from './rail_drag';
import { cellsOf, displayImageIndices, orderedGroupIndices, pageInfo, videoOccurrenceKeys } from './state.js';

type Item = Pick<RailDragItem, 'kind' | 'index'>;

function preservedOffsets(before: Comparison, after: Comparison, state: ViewState,
  groupOrder: number[], members: number[][]) {
  if (!state.video_offsets || before.media_kind !== 'video') return state.video_offsets;
  const oldKeys = videoOccurrenceKeys(before), newKeys = videoOccurrenceKeys(after);
  const offsets = { ...state.video_offsets };
  groupOrder.forEach((oldGroup, newGroup) => {
    members[oldGroup].forEach((oldMember, newMember) => {
      const oldKey = oldKeys[oldGroup][oldMember], newKey = newKeys[newGroup][newMember];
      if (!oldKey || !newKey || oldKey === newKey) return;
      const offset = state.video_offsets![oldKey];
      if (offset === undefined) delete offsets[newKey];
      else offsets[newKey] = offset;
    });
  });
  return offsets;
}

/** Project the visible order to the temporary comparison before applying one drag. */
export function orderRail(comparison: Comparison, state: ViewState, source: Item, target: Item, placement: RailPlacement) {
  if (source.kind !== target.kind) return;
  const page = pageInfo(comparison, state.layout, state.group_index, state);
  const groups = comparison.groups;
  let next: Comparison, slots: number[], groupOrder: number[] | undefined;
  let targetSlot: number | undefined;
  let pageFor = (index: number) => index;
  const movesGroups = !!groups?.length && (source.kind === 'group' || state.grouping !== 'within');
  const remapAllSlots = movesGroups && state.grouping !== 'within';
  let videoOffsets = state.video_offsets;

  if (groups?.length) {
    const displayedGroups = orderedGroupIndices(comparison, state) as number[];
    const members = groups.map(group => displayImageIndices({ ...comparison, groups: undefined, images: group.images },
      { natural_sort: state.natural_sort }) as number[]);
    groupOrder = displayedGroups;
    slots = members[page.groupIndex]?.slice(page.start, page.end).map((_, index) => index) ?? [];
    if (movesGroups) {
      const from = source.kind === 'group' ? displayedGroups.indexOf(source.index) : source.index;
      const to = target.kind === 'group' ? displayedGroups.indexOf(target.index) : target.index;
      const moved = moveRailItem(displayedGroups, from, to, placement);
      if (!moved.changed) return;
      groupOrder = moved.items;
      if (source.kind === 'asset') targetSlot = moved.index;
      if (remapAllSlots) slots = groupOrder.map(group => displayedGroups.indexOf(group));
      else {
        const starts = new Map<number, number>();
        let start = 0;
        for (const group of groupOrder) {
          starts.set(group, start);
          start += Math.max(1, Math.ceil(groups[group].images.length / cellsOf(state.layout)));
        }
        pageFor = index => {
          const old = pageInfo(comparison, state.layout, index, state);
          return (starts.get(old.groupIndex) ?? 0) + old.groupPage;
        };
      }
    } else {
      const sequence = members[page.groupIndex];
      if (!sequence) return;
      const moved = moveRailItem(sequence, page.start + source.index, page.start + target.index, placement);
      if (!moved.changed) return;
      const formerSlots = sequence.slice(page.start, page.end);
      slots = moved.items.slice(page.start, page.end).map(index => formerSlots.indexOf(index));
      members[page.groupIndex] = moved.items;
      targetSlot = moved.index - page.start;
    }
    const ordered = groupOrder.map(groupIndex => {
      const group = groups[groupIndex], order = members[groupIndex];
      return order.every((value, index) => value === index) ? group
        : { ...group, images: order.map(index => group.images[index]) };
    });
    const selection = comparison.selection;
    next = { ...comparison, groups: ordered, images: ordered.flatMap(group => group.images) };
    if (selection?.groups?.length) next.selection = { ...selection, groups: groupOrder.map(index => selection.groups![index]) };
    videoOffsets = preservedOffsets(comparison, next, state, groupOrder, members);
  } else {
    if (source.kind !== 'asset') return;
    const sequence = displayImageIndices(comparison, state) as number[];
    const moved = moveRailItem(sequence, page.start + source.index, page.start + target.index, placement);
    if (!moved.changed) return;
    const formerSlots = sequence.slice(page.start, page.end);
    slots = moved.items.slice(page.start, page.end).map(index => formerSlots.indexOf(index));
    next = { ...comparison, images: moved.items.map(index => comparison.images[index]) };
    targetSlot = moved.index - page.start;
    videoOffsets = preservedOffsets(comparison, next, state, [0], [moved.items]);
  }

  return { comparison: next, slots, groupOrder, movesGroups, remapAllSlots, videoOffsets, targetSlot, pageFor };
}

export function reorderedPanels(panels: PanelState[], slots: number[]) {
  if (!panels.length || !slots.length) return panels;
  const defaultPanel: PanelState = { view: null, rotation: 0, flip_x: false, flip_y: false, stretch: 1 };
  return slots.map(slot => panels[slot] ?? defaultPanel).concat(panels.slice(slots.length));
}
