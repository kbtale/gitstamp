import { definePrimitive } from '@ui-sdk/core';
import type { ContributionLevel } from '../types';
import { el } from './studio-dom';

const uid = (prefix: string): string => `${prefix}-${Math.random().toString(36).slice(2, 7)}`;

const segmentedPrimitive = definePrimitive({
  name: 'segmented-control',
  options: { initialValue: 'string' },
  state: (options: { initialValue?: string }) => ({ value: options.initialValue ?? '' }),
  api: (ctx) => ({
    setValue: (value: string) => ctx.store.set({ value }),
    getValue: () => ctx.store.get().value
  }),
  slots: (slot) => ({ root: slot({}) })
});

const sliderPrimitive = definePrimitive({
  name: 'range-slider',
  options: { initialValue: 'number', min: 'number', max: 'number' },
  state: (options: { initialValue?: number; min?: number; max?: number }) => ({
    value: options.initialValue ?? 0,
    min: options.min ?? 0,
    max: options.max ?? 100
  }),
  api: (ctx) => ({
    setValue: (value: number) => {
      const { min, max } = ctx.store.get();
      ctx.store.set({ value: Math.max(min, Math.min(max, value)) });
    },
    getValue: () => ctx.store.get().value
  }),
  slots: (slot) => ({ root: slot({}) })
});

const togglePrimitive = definePrimitive({
  name: 'toggle-switch',
  options: { initialChecked: 'boolean' },
  state: (options: { initialChecked?: boolean }) => ({ checked: Boolean(options.initialChecked) }),
  api: (ctx) => ({
    setChecked: (checked: boolean) => ctx.store.set({ checked }),
    isChecked: () => ctx.store.get().checked
  }),
  slots: (slot) => ({ root: slot({}) })
});

const brushPrimitive = definePrimitive({
  name: 'brush-palette',
  options: { initialBrush: 'number' },
  state: (options: { initialBrush?: ContributionLevel }) => ({
    brush: options.initialBrush ?? 4
  }),
  api: (ctx) => ({
    setBrush: (brush: ContributionLevel) => ctx.store.set({ brush }),
    getBrush: () => ctx.store.get().brush
  }),
  slots: (slot) => ({ root: slot({}) })
});

export interface SegmentedControlProps<T extends string> {
  container: HTMLElement;
  options: Array<{ label: string; value: T; id?: string }>;
  initialValue: T;
  variant?: 'pill' | 'tabs';
  onChange: (value: T) => void;
}

export function createSegmentedControl<T extends string>({
  container,
  options,
  initialValue,
  variant = 'pill',
  onChange
}: SegmentedControlProps<T>) {
  const inst = segmentedPrimitive({ id: uid('seg'), initialValue });
  const isTabs = variant === 'tabs';
  const attr = isTabs ? 'aria-selected' : 'aria-checked';

  container.replaceChildren();
  container.className = isTabs ? 'dock-tabs-list' : 'segmented-control';
  container.setAttribute('role', isTabs ? 'tablist' : 'radiogroup');

  const buttons = options.map((opt) => {
    const btn = el('button', {
      className: isTabs ? 'dock-tab-btn' : 'segmented-button',
      text: opt.label,
      attrs: { type: 'button', role: isTabs ? 'tab' : 'radio', ...(opt.id ? { id: opt.id } : {}) }
    });
    btn.addEventListener('click', () => {
      inst.api.setValue(opt.value);
      onChange(opt.value);
    });
    container.appendChild(btn);
    return { btn, val: opt.value };
  });

  const sync = () => {
    const current = inst.api.getValue();
    for (const { btn, val } of buttons) {
      const active = val === current;
      btn.classList.toggle('active', active);
      btn.setAttribute(attr, String(active));
    }
  };
  inst.subscribe(sync);
  sync();

  return {
    setValue: (val: T) => inst.api.setValue(val),
    getValue: (): T => options.find((o) => o.value === inst.api.getValue())?.value ?? initialValue
  };
}

export interface SliderProps {
  container: HTMLElement;
  min: number;
  max: number;
  initialValue: number;
  label: string;
  onChange: (value: number) => void;
}

export function createSlider({ container, min, max, initialValue, label, onChange }: SliderProps) {
  const inst = sliderPrimitive({ id: uid('slider'), initialValue, min, max });
  const inputId = uid('slider-input');
  const fillPct = (v: number) => Math.max(0, Math.min(100, Math.round(((v - min) / (max - min)) * 100)));

  const display = el('span', { className: 'slider-display', text: String(initialValue) });
  const labelNode = el('label', { className: 'control-label', attrs: { for: inputId } }, [
    el('span', { text: label }),
    display
  ]);
  const input = el('input', {
    className: 'range-slider',
    attrs: {
      type: 'range',
      id: inputId,
      min: String(min),
      max: String(max),
      value: String(initialValue)
    }
  });
  container.replaceChildren(labelNode, input);

  const sync = () => {
    const val = inst.api.getValue();
    input.value = String(val);
    display.textContent = String(val);
    input.style.setProperty('--slider-fill', `${String(fillPct(val))}%`);
  };

  input.addEventListener('input', () => {
    const val = Number(input.value);
    inst.api.setValue(val);
    onChange(val);
  });

  inst.subscribe(sync);
  sync();

  return {
    setValue: (val: number) => inst.api.setValue(val),
    getValue: () => inst.api.getValue()
  };
}

export interface ToggleSwitchProps {
  container: HTMLElement;
  label: string;
  initialChecked: boolean;
  onChange: (checked: boolean) => void;
}

export function createToggleSwitch({ container, label, initialChecked, onChange }: ToggleSwitchProps) {
  const inst = togglePrimitive({ id: uid('toggle'), initialChecked });
  const toggleId = uid('toggle-input');
  const input = el('input', { attrs: { type: 'checkbox', id: toggleId } });
  input.checked = initialChecked;

  const wrapper = el('div', { className: 'toggle-switch-wrapper' }, [
    el('label', { className: 'control-label', text: label, attrs: { for: toggleId } }),
    el('label', { className: 'toggle-switch', attrs: { for: toggleId } }, [
      input,
      el('span', { className: 'slider-knob' })
    ])
  ]);
  container.replaceChildren(wrapper);

  input.addEventListener('change', () => {
    inst.api.setChecked(input.checked);
    onChange(input.checked);
  });
  inst.subscribe(() => {
    input.checked = inst.api.isChecked();
  });

  return {
    setChecked: (checked: boolean) => inst.api.setChecked(checked),
    isChecked: () => inst.api.isChecked()
  };
}

export interface BrushPaletteProps {
  container: HTMLElement;
  initialBrush: ContributionLevel;
  showLabel?: boolean;
  onChange: (level: ContributionLevel) => void;
}

export function createBrushPalette({ container, initialBrush, showLabel = false, onChange }: BrushPaletteProps) {
  const inst = brushPrimitive({ id: uid('brush'), initialBrush });
  container.className = 'brush-palette';
  container.setAttribute('role', 'radiogroup');
  container.setAttribute('aria-label', 'Brush shade');
  container.replaceChildren();
  if (showLabel) container.appendChild(el('span', { className: 'brush-palette-label', text: 'Brush' }));

  const levels: readonly ContributionLevel[] = [0, 1, 2, 3, 4];
  const chips = levels.map((lvl) => {
    const chip = el('button', {
      className: `brush-chip brush-${String(lvl)}`,
      title: lvl === 0 ? 'Erase (0)' : `Shade Level ${String(lvl)} (${String(lvl)})`,
      attrs: {
        type: 'button',
        role: 'radio',
        'aria-label': lvl === 0 ? 'Erase (shortcut 0)' : `Shade level ${String(lvl)} (shortcut ${String(lvl)})`
      }
    });
    chip.addEventListener('click', () => {
      inst.api.setBrush(lvl);
      onChange(lvl);
    });
    container.appendChild(chip);
    return { node: chip, level: lvl };
  });

  const sync = () => {
    const current = inst.api.getBrush();
    for (const { node, level } of chips) {
      const active = level === current;
      node.classList.toggle('active', active);
      node.setAttribute('aria-checked', String(active));
    }
  };
  inst.subscribe(sync);
  sync();

  return {
    setBrush: (level: ContributionLevel) => inst.api.setBrush(level),
    getBrush: () => inst.api.getBrush()
  };
}
