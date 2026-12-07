import { definePrimitive } from '@ui-sdk/core';
import { ContributionLevel } from '../types';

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

  container.innerHTML = '';
  container.className = isTabs ? 'dock-tabs-list' : 'segmented-control';
  container.setAttribute('role', isTabs ? 'tablist' : 'radiogroup');

  const buttons = options.map((opt) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = isTabs ? 'dock-tab-btn' : 'segmented-button';
    if (opt.id) btn.id = opt.id;
    btn.textContent = opt.label;
    btn.setAttribute('role', isTabs ? 'tab' : 'radio');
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

  container.innerHTML = `<label class="control-label" for="${inputId}"><span>${label}</span><span class="slider-display">${initialValue}</span></label><input type="range" id="${inputId}" class="range-slider" min="${min}" max="${max}" value="${initialValue}" />`;

  const input = container.querySelector<HTMLInputElement>('input');
  const display = container.querySelector<HTMLElement>('.slider-display');
  if (!input || !display) throw new Error('Failed to initialize slider control');

  const sync = () => {
    const val = inst.api.getValue();
    input.value = String(val);
    display.textContent = String(val);
    input.style.setProperty('--slider-fill', `${fillPct(val)}%`);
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
  container.innerHTML = `<div class="toggle-switch-wrapper"><label class="control-label" for="${toggleId}">${label}</label><label class="toggle-switch" for="${toggleId}"><input type="checkbox" id="${toggleId}" ${initialChecked ? 'checked' : ''} /><span class="slider-knob"></span></label></div>`;

  const input = container.querySelector<HTMLInputElement>('input');
  if (!input) throw new Error('Failed to initialize toggle control');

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
  container.innerHTML = showLabel ? '<span class="brush-palette-label">Brush</span>' : '';

  const levels: readonly ContributionLevel[] = [0, 1, 2, 3, 4];
  const chips = levels.map((lvl) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = `brush-chip brush-${lvl}`;
    chip.setAttribute('role', 'radio');
    chip.setAttribute('aria-label', lvl === 0 ? 'Erase (shortcut 0)' : `Shade level ${lvl} (shortcut ${lvl})`);
    chip.title = lvl === 0 ? 'Erase (0)' : `Shade Level ${lvl} (${lvl})`;
    chip.addEventListener('click', () => {
      inst.api.setBrush(lvl);
      onChange(lvl);
    });
    container.appendChild(chip);
    return { el: chip, level: lvl };
  });

  const sync = () => {
    const current = inst.api.getBrush();
    for (const { el, level } of chips) {
      const active = level === current;
      el.classList.toggle('active', active);
      el.setAttribute('aria-checked', String(active));
    }
  };
  inst.subscribe(sync);
  sync();

  return {
    setBrush: (level: ContributionLevel) => inst.api.setBrush(level),
    getBrush: () => inst.api.getBrush()
  };
}
