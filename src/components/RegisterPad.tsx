"use client";

import { registerAmount } from "../lib/hardware/register";

type Props = {
  value: number;
  replace?: boolean;
  onChange: (amount: number) => void;
  disabled?: boolean;
};

export function RegisterPad({ value, replace, onChange, disabled }: Props) {
  return (
    <div role="group" aria-label="Cash keypad" className="register-pad">
      {["1", "2", "3", "4", "5", "6", "7", "8", "9", "Clear", "0", "Delete"].map(key => {
        const next = registerAmount(value, key, replace);
        return (
          <button
            type="button"
            key={key}
            disabled={disabled || (!replace && key.length === 1 && next === value && value !== 0)}
            onClick={() => onChange(next)}
            className={`min-h-12 touch-manipulation rounded-xl border border-kan-navy/15 font-bold text-kan-navy shadow-sm active:bg-kan-teal/40 disabled:opacity-40 ${
              key.length === 1 ? "bg-white text-xl" : "bg-kan-navy/10 text-sm"
            }`}
          >
            {key}
          </button>
        );
      })}
    </div>
  );
}
