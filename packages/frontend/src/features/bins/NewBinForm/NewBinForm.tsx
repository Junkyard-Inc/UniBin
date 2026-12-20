import { useState } from "react";
import { Field, Select } from "../../../components/Form";
import { BIN_TYPES, UI_TEXT } from "../../../utils";
import Drawer from "../../../components/Drawer/Drawer";
import Button from "../../../components/Button/Button";
import BinTypeChips from "../BinTypeChips/BinTypeChips";

//style
import "./NewBinForm.css";

export type BinCondition = "Full" | "Empty" | "Broken" | "Removed" | "Aflame";

export interface NewBinItem {
  type: string;
  state: BinCondition;
}

interface NewBinsFormProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (items: NewBinItem[]) => void;
  isSubmitting?: boolean;
  submitError?: string | null;
}

const BIN_STATES_OPTIONS = (
  Object.keys(UI_TEXT.addBin.states) as BinCondition[]
).map((value) => ({
  value,
  label: UI_TEXT.addBin.states[value],
}));

export function NewBinForm(props: NewBinsFormProps) {
  const [selectedTypes, setSelectedTypes] = useState<string[]>([]);
  const [stateByType, setStateByType] = useState<
    Partial<Record<string, BinCondition>>
  >({});
  const [errors, setErrors] = useState<{
    types?: string;
    states?: Record<string, string>;
  }>({});

  const onSelectedTypes = (next: string[]) => {
    setSelectedTypes(next);
    setStateByType((prev) => {
      const nextState: Partial<Record<string, BinCondition>> = {};
      for (const t of next) {
        const v = prev[t];
        if (v) nextState[t] = v;
      }
      return nextState;
    });
  };

  // Form verification before submitting (verifies the input values only)
  const handleSubmit = () => {
    const nextErrors: typeof errors = {};
    if (selectedTypes.length === 0) nextErrors.types = UI_TEXT.errors.required;

    const statusErrors: Record<string, string> = {};
    const items: NewBinItem[] = [];
    for (const type of selectedTypes) {
      if (!stateByType[type]) statusErrors[type] = UI_TEXT.errors.required;
      else items.push({ type, state: stateByType[type] });
    }
    if (Object.keys(statusErrors).length) nextErrors.states = statusErrors;

    setErrors(nextErrors);
    if (nextErrors.types || nextErrors.states) return;

    props.onSubmit(items);
  };

  return (
    <Drawer
      className="new-bin"
      open={props.isOpen}
      onOpenChange={props.onOpenChange}
      title={UI_TEXT.addBin.drawerTitle}
      description={UI_TEXT.addBin.drawerDescription}
    >
      <form
        className="new-bin--form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          handleSubmit();
        }}
      >
        <Field label={UI_TEXT.addBin.typeLabel} required error={errors.types}>
          <BinTypeChips
            value={selectedTypes}
            onValueChange={onSelectedTypes}
            mode="multiple"
            layout="grid"
            ariaLabel={UI_TEXT.map.quickFiltersAria}
          />
        </Field>
        {/* For each bin type selected it's shown a Select Field for the corresponding state */}
        {selectedTypes.map((type) => (
          <Field
            key={type}
            label={`${UI_TEXT.addBin.stateLabel} - Bidone ${BIN_TYPES[type as keyof typeof BIN_TYPES] ?? type}`}
            required
            error={errors.states?.[type]}
            helperText={`Selezionare lo stato del bidone per questa tipologia di rifiuti: ${BIN_TYPES[type as keyof typeof BIN_TYPES] ?? type}`}
          >
            <Select
              items={BIN_STATES_OPTIONS}
              value={stateByType[type] ?? ""} // default is empty
              onValueChange={(v) =>
                setStateByType((prev) => ({
                  ...prev,
                  [type]: v as BinCondition,
                }))
              }
              placeholder={UI_TEXT.addBin.statePlaceholder}
              invalid={Boolean(errors.states?.[type])}
            />
          </Field>
        ))}
        <div className="new-bin--buttons">
          <Button variant="primary" type="submit" disabled={props.isSubmitting}>
            {UI_TEXT.addBin.submitCta}
          </Button>
        </div>
      </form>
    </Drawer>
  );
}

export default NewBinForm;
