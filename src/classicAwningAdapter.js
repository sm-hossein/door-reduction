import legacyClassicEngine from "./legacy/classic-awning/mkz.cjs";

const PRODUCT_KEY = "RETRACTABLE AWNING - CLASSIC";

const defined = value => Object.fromEntries(Object.entries(value)
  .filter(([, item]) => item !== null && item !== undefined));

const COMPONENT_FIELDS = [
  ["BackBar", "classic.frame.back-bar", "classic.back-bar", "Frame", "Back Bar", value => value],
  ["FrontBar", "classic.frame.front-bar", "classic.front-bar", "Frame", "Front Bar", value => ({ cutLength: value?.[0] ?? value, note: value?.[1] ?? "" })],
  ["RollerTube", "classic.frame.roller-tube", null, "Frame", "Roller Tube", value => value],
  ["Projection", "classic.frame.arms", "classic.projection-arm", "Frame", "Arms", value => ({ projection: value?.[0] ?? value, quantity: value?.[1] ?? null })],
  ["Attach", "classic.frame.arm-attachments", null, "Frame", "Arm Attachments", value => value],
  ["CenterSupport", "classic.frame.center-support", null, "Frame", "Center Support", value => value],
  ["CustomBrackets", "classic.mount.brackets", "classic.mounting-bracket", "Mounting", "Brackets", (value, output) => ({ selection: value, quantity: output.QtyOfBrackets ?? null })],
  ["Backboard", "classic.mount.backboard", null, "Mounting", "Backboard", value => value],
  ["Motor", "classic.operator.motor", "classic.motor", "Operator", "Motor", value => value],
  ["Crank", "classic.operator.crank", "classic.crank", "Operator", "Crank", value => value],
  ["Switch_TX", "classic.controls.switch-transmitter", "classic.remote-control", "Controls", "Switch / Transmitter", value => value],
  ["Controls", "classic.controls.motion-sensor", "classic.motion-sensor", "Controls", "Motion Sensor", value => value],
  ["Cord_Plug", "classic.controls.cord-plug", "classic.wall-plug", "Controls", "Cord / Plug", value => value],
  ["Hood", "classic.hood.assembly", "classic.hood", "Hood", "Housing / Hood", (value, output) => ({ hood: value, housing: output.Housing ?? null })],
  ["WindLegs", "classic.accessory.wind-legs", "classic.wind-legs", "Accessories", "Wind Support Legs", value => value],
  ["Material", "classic.fabric.main", "classic.main-fabric", "Fabric", "Main Cover", (value, output) => defined({ material: value, panels: output.PanelsCutLength, finishedWidth: output.FinishedWidth, totalYardage: output.TotalYardage })],
  ["Valance", "classic.fabric.valance", "classic.valance", "Fabric", "Valance", value => ({ style: value?.[0] ?? value, height: value?.[1] ?? null })],
  ["Binding", "classic.fabric.binding", null, "Fabric", "Binding", value => value],
  ["FrontCurtain", "classic.fabric.front-curtain", "classic.front-curtain", "Fabric", "Front Curtain", (value, output) => ({ selection: value, type: output.FrontCurtainType ?? null, color: output.FrontCurtainColor ?? null, openness: output.FrontCurtainOpenness ?? null, drop: output.FrontCurtainDropSize ?? null })],
  ["WinterCover", "classic.accessory.winter-cover", "classic.winter-cover", "Accessories", "Winter Cover", value => value],
  ["Other", "classic.accessory.other-hardware", null, "Accessories", "Other Hardware", value => value]
];

const CONSUMED_FIELDS = new Set(COMPONENT_FIELDS.flatMap(([field]) => [field]));
for (const field of ["QtyOfBrackets", "Housing", "PanelsCutLength", "FinishedWidth", "TotalYardage", "FrontCurtainType", "FrontCurtainColor", "FrontCurtainOpenness", "FrontCurtainDropSize"]) CONSUMED_FIELDS.add(field);

async function invokeLegacyEngine(engine, input) {
  let written = false;
  let output;
  const io = {
    getParameter(name) {
      if (name !== "request_object") throw new Error(`Unexpected legacy parameter: ${name}`);
      return { params: { AMPFactorDetail: JSON.stringify(input) } };
    },
    write(value) {
      if (written) throw new Error("Classic Awning engine wrote more than once");
      written = true;
      output = value;
    }
  };
  await engine({}, io);
  if (!written) throw new Error("Classic Awning engine produced no output");
  if (!output || typeof output !== "object" || Array.isArray(output)) throw new Error("Classic Awning engine produced an invalid output");
  return output;
}

function structuredResult(output) {
  const components = COMPONENT_FIELDS
    .filter(([field]) => Object.hasOwn(output, field))
    .map(([field, requirementKey, componentId, group, section, transform]) => ({
      requirementKey, componentId, group, section, sourceField: field,
      value: transform(output[field], output)
    }));
  const attributes = Object.fromEntries(Object.entries(output).filter(([field]) => !CONSUMED_FIELDS.has(field)));
  return { productDefinitionKey: PRODUCT_KEY, components, attributes, legacyOutput: output };
}

export function createClassicAwningAdapter({ engine = legacyClassicEngine } = {}) {
  if (typeof engine !== "function") throw new TypeError("Classic Awning engine is required");
  return {
    productDefinitionKey: PRODUCT_KEY,
    async calculate(input) {
      if (input?.type !== PRODUCT_KEY) throw new Error(`Classic Awning adapter cannot calculate ${input?.type || "an empty product type"}`);
      const output = await invokeLegacyEngine(engine, { ...input, functionType: "reduction" });
      return structuredResult(output);
    }
  };
}

export function createReductionDispatcher(adapters) {
  const byProduct = new Map(Object.values(adapters || {}).filter(Boolean)
    .map(adapter => [adapter.productDefinitionKey, adapter]));
  return {
    calculate(input) {
      const adapter = byProduct.get(input?.type);
      if (!adapter) return Promise.reject(new Error(`No reduction adapter for ${input?.type || "an empty product type"}`));
      return adapter.calculate(input);
    }
  };
}
