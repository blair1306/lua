import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MachineWelcome, MACHINE_WELCOME_EXAMPLES, chooseMachineExample } from "./MachineWelcome";

function renderWelcome(overrides: Partial<React.ComponentProps<typeof MachineWelcome>> = {}) {
  const props = {
    programText: "return 1",
    bytecodeCount: 2,
    onStep: vi.fn(),
    onRun: vi.fn(),
    onChooseExample: vi.fn(),
    ...overrides,
  };
  return { html: renderToStaticMarkup(<MachineWelcome {...props} />), props };
}

describe("MachineWelcome", () => {
  it("renders examples without executing; selection calls only the explicit callback", () => {
    const { html, props } = renderWelcome();
    expect(html).toContain("A small branch");
    expect(props.onStep).not.toHaveBeenCalled();
    expect(props.onRun).not.toHaveBeenCalled();
    chooseMachineExample("branch", props.onChooseExample);
    expect(props.onChooseExample).toHaveBeenCalledWith(MACHINE_WELCOME_EXAMPLES[1]);
    expect(props.onStep).not.toHaveBeenCalled();
    expect(props.onRun).not.toHaveBeenCalled();
  });

  it("shows a compile diagnostic and disables execution", () => {
    const { html } = renderWelcome({ compileState: "error", compileError: "unexpected symbol" });
    expect(html).toContain("Compile error: unexpected symbol");
    expect(html).toContain('class="machine-welcome-primary" disabled=""');
    expect(html).toContain('type="button" disabled="">Run');
  });

  it("describes successful compilation separately from unavailable execution", () => {
    const { html } = renderWelcome({ compileState: "unavailable", bytecodeCount: 3 });
    expect(html).toContain("Compilation is currently unavailable");
    expect(html).not.toContain("Compile error");
    expect(html).toContain('class="machine-welcome-primary" disabled=""');
  });

  it("reports readiness and enables explicit Step and Run actions", () => {
    const { html } = renderWelcome({ bytecodeCount: 1 });
    expect(html).toContain("Ready to explore");
    expect(html).toContain('class="machine-welcome-primary">Step');
    expect(html).toContain('type="button">Run');
  });
});
