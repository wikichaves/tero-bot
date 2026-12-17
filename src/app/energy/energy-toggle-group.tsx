"use client";

import { Toggle } from "@base-ui/react/toggle";
import { ToggleGroup } from "@base-ui/react/toggle-group";
import { useRouter } from "next/navigation";

type Props = {
  label: string;
  value: string;
  options: { value: string; label: string }[];
};

export function EnergyToggleGroup({ label, value, options, onChange }: Props & {
  onChange: (next: string) => void;
}) {
  return (
    <ToggleGroup
      aria-label={label}
      value={[value]}
      onValueChange={([next]) => { if (next && next !== value) onChange(next); }}
      className="inline-flex w-fit rounded-lg border bg-muted/60 p-0.5"
    >
      {options.map(option => (
        <Toggle key={option.value} value={option.value}
          className="h-8 cursor-pointer whitespace-nowrap rounded-md px-3 text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring data-pressed:bg-foreground data-pressed:text-background">
          {option.label}
        </Toggle>
      ))}
    </ToggleGroup>
  );
}

export function EnergyRangeSelector(props: Props) {
  const router = useRouter();
  return <EnergyToggleGroup {...props} onChange={next =>
    router.push(next === "24h" ? "/energy" : "/energy?range=" + encodeURIComponent(next), {scroll: false})
  } />;
}
