import { useEffect, useRef, useState } from "react";
import type { Dispatch, KeyboardEvent, MouseEvent } from "react";
import { Check, Monitor, Moon, RotateCcw, Sun, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { ACCENT_PRESETS, FONT_SIZES, normaliseHex, readableOn } from "../appearance";
import type { Action } from "../state";
import type { Appearance, ThemeChoice } from "../types";

interface AppearanceDialogProps {
  appearance: Appearance;
  panesAtDefault: boolean;
  dispatch: Dispatch<Action>;
  onClose: () => void;
}

const THEMES: readonly { value: ThemeChoice; label: string; icon: LucideIcon }[] = [
  { value: "system", label: "System", icon: Monitor },
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
];

export default function AppearanceDialog({
  appearance,
  panesAtDefault,
  dispatch,
  onClose,
}: AppearanceDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const { theme, accent, fontSize } = appearance;
  const [hex, setHex] = useState(accent);
  const hexInvalid = normaliseHex(hex) === null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.addEventListener("close", onClose);
    if (!dialog.open) dialog.showModal();
    return () => dialog.removeEventListener("close", onClose);
  }, [onClose]);

  useEffect(() => {
    setHex((current) => (normaliseHex(current) === accent ? current : accent));
  }, [accent]);

  const set = (patch: Partial<Appearance>) => dispatch({ type: "setAppearance", patch });
  const close = () => dialogRef.current?.close();

  const onHexChange = (value: string) => {
    setHex(value);
    const next = normaliseHex(value);
    if (next) set({ accent: next });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (event.key === "Escape") event.stopPropagation();
  };

  const onMouseDown = (event: MouseEvent<HTMLDialogElement>) => {
    if (event.target === event.currentTarget) close();
  };

  return (
    <dialog
      ref={dialogRef}
      className="dialog"
      aria-labelledby="appearance-title"
      onKeyDown={onKeyDown}
      onMouseDown={onMouseDown}
    >
      <header className="dialog-head">
        <h2 id="appearance-title">Appearance</h2>
        <button
          type="button"
          className="icon-btn"
          aria-label="Close appearance settings"
          title="Close"
          onClick={close}
        >
          <X size={16} strokeWidth={1.9} aria-hidden="true" />
        </button>
      </header>

      <div className="dialog-body">
        <fieldset className="setting">
          <legend className="setting-title">Theme</legend>
          <div className="seg">
            {THEMES.map(({ value, label, icon: Icon }) => (
              <label key={value}>
                <input
                  className="sr-only"
                  type="radio"
                  name="appearance-theme"
                  checked={theme === value}
                  onChange={() => set({ theme: value })}
                />
                <span className="seg-option">
                  <Icon size={14} strokeWidth={1.9} aria-hidden="true" />
                  {label}
                </span>
              </label>
            ))}
          </div>
          <p className="setting-hint">System follows the Windows light or dark setting.</p>
        </fieldset>

        <fieldset className="setting">
          <legend className="setting-title">Accent colour</legend>
          <div className="swatches">
            {ACCENT_PRESETS.map((preset) => (
              <label key={preset.value} title={preset.name}>
                <input
                  className="sr-only"
                  type="radio"
                  name="appearance-accent"
                  aria-label={preset.name}
                  checked={accent === preset.value}
                  onChange={() => set({ accent: preset.value })}
                />
                <span
                  className="swatch"
                  style={{ background: preset.value, color: readableOn(preset.value) }}
                >
                  <Check size={15} strokeWidth={2.6} aria-hidden="true" />
                </span>
              </label>
            ))}
          </div>
          <div className="custom-colour">
            <label htmlFor="appearance-custom">Custom</label>
            <input
              id="appearance-custom"
              className="colour-well"
              type="color"
              value={accent}
              title="Choose a custom colour"
              onChange={(event) => set({ accent: event.target.value.toLowerCase() })}
            />
            <input
              className="hex-input"
              type="text"
              value={hex}
              maxLength={7}
              spellCheck={false}
              autoComplete="off"
              aria-label="Accent colour hex value"
              aria-invalid={hexInvalid}
              onChange={(event) => onHexChange(event.target.value)}
              onBlur={() => setHex(accent)}
            />
          </div>
          <div className="preview" aria-hidden="true">
            <span className="preview-label">Preview</span>
            <span className="preview-chip">Selected item</span>
            <span className="preview-button">Primary button</span>
          </div>
          <p className="setting-hint">
            Button text and selection colours adjust automatically so they stay readable.
          </p>
        </fieldset>

        <fieldset className="setting">
          <legend className="setting-title">Reading text size</legend>
          <div className="seg">
            {FONT_SIZES.map(({ value, label }) => (
              <label key={value}>
                <input
                  className="sr-only"
                  type="radio"
                  name="appearance-font"
                  checked={fontSize === value}
                  onChange={() => set({ fontSize: value })}
                />
                <span className="seg-option">{label}</span>
              </label>
            ))}
          </div>
          <p className="setting-hint">Applies to chat notes and document pages.</p>
        </fieldset>

        <section className="setting setting-row" aria-labelledby="appearance-panes">
          <div>
            <h3 id="appearance-panes" className="setting-title">
              Pane widths
            </h3>
            <p className="setting-hint">
              {panesAtDefault
                ? "The explorer and chat panel are at their default widths."
                : "Return the explorer and chat panel to their default widths."}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-small"
            disabled={panesAtDefault}
            onClick={() => dispatch({ type: "resetPaneWidths" })}
          >
            Reset pane widths
          </button>
        </section>
      </div>

      <footer className="dialog-foot">
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => dispatch({ type: "resetAppearance" })}
        >
          <RotateCcw size={14} strokeWidth={2} aria-hidden="true" />
          Restore defaults
        </button>
        <button type="button" className="btn btn-primary" onClick={close}>
          Done
        </button>
      </footer>
    </dialog>
  );
}
