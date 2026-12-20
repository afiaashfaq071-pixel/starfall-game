import { DEFAULT_PARAMS, TUNABLE, type VehicleParams } from '../game/params';

/**
 * Developer tuning panel, shown only with ?tune=1. Sliders edit the live parameters.
 * "Copy JSON" copies the values so a tuned set can be pasted into params.ts.
 */
export class TuningPanel {
  private readonly root = document.createElement('div');

  constructor(params: VehicleParams) {
    this.root.id = 'tune';
    const title = document.createElement('div');
    title.className = 'title';
    title.textContent = 'Tuning';
    title.addEventListener('click', () => this.root.classList.toggle('collapsed'));
    this.root.append(title);

    const body = document.createElement('div');
    body.className = 'body';
    const labels = new Map<keyof VehicleParams, HTMLElement>();
    const sliders = new Map<keyof VehicleParams, HTMLInputElement>();

    for (const t of TUNABLE) {
      const row = document.createElement('label');
      const name = document.createElement('span');
      name.textContent = t.key;
      const val = document.createElement('b');
      const input = document.createElement('input');
      input.type = 'range';
      input.min = String(t.min);
      input.max = String(t.max);
      input.step = String(t.step);
      input.value = String(params[t.key]);
      val.textContent = String(params[t.key]);
      input.addEventListener('input', () => {
        params[t.key] = Number(input.value);
        val.textContent = input.value;
      });
      // Give keys back to the game after touching a slider.
      input.addEventListener('change', () => input.blur());
      row.append(name, val, input);
      body.append(row);
      labels.set(t.key, val);
      sliders.set(t.key, input);
    }

    const buttons = document.createElement('div');
    buttons.className = 'buttons';
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.textContent = 'Copy JSON';
    copy.addEventListener('click', () => {
      const json = JSON.stringify(params, null, 2);
      const done = (): void => {
        copy.textContent = 'Copied';
        setTimeout(() => (copy.textContent = 'Copy JSON'), 1200);
      };
      if (navigator.clipboard) void navigator.clipboard.writeText(json).then(done, () => window.prompt('Copy this JSON', json));
      else window.prompt('Copy this JSON', json);
    });
    const reset = document.createElement('button');
    reset.type = 'button';
    reset.textContent = 'Defaults';
    reset.addEventListener('click', () => {
      Object.assign(params, DEFAULT_PARAMS);
      for (const t of TUNABLE) {
        sliders.get(t.key)!.value = String(params[t.key]);
        labels.get(t.key)!.textContent = String(params[t.key]);
      }
    });
    buttons.append(copy, reset);
    body.append(buttons);
    this.root.append(body);
    document.body.append(this.root);
  }
}
