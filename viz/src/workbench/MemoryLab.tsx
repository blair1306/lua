import type { AbiLayout, LuaBlock } from "../worker/protocol";
import "./MemoryLab.css";

export type MemoryLabProps = {
  abi?: AbiLayout | null;
  blocks: LuaBlock[];
  address?: number | null;
  bytes?: number[] | null;
};

const unavailable = "Unavailable — not supplied.";

function addressLabel(address?: number | null): string {
  return address === undefined || address === null || !Number.isFinite(address)
    ? unavailable
    : `0x${Math.trunc(address).toString(16).padStart(8, "0")}`;
}

export function MemoryLab({ abi, blocks, address, bytes }: MemoryLabProps) {
  const hasAddress = address !== undefined && address !== null && Number.isFinite(address);
  const allocation = hasAddress ? (blocks ?? []).find((block) => block.address === address) : undefined;
  const hasBytes = Array.isArray(bytes);

  return (
    <section className="memory-lab" aria-labelledby="memory-lab-title">
      <header className="memory-lab__header">
        <div>
          <h2 id="memory-lab-title">Memory lab</h2>
          <p>ABI layout and supplied allocation evidence. No memory is inferred.</p>
        </div>
        <div className="memory-lab__address"><span>Address</span><strong>{addressLabel(address)}</strong></div>
      </header>

      <section className="memory-lab__section" aria-labelledby="memory-lab-layout-title">
        <h3 id="memory-lab-layout-title">ABI struct layout</h3>
        {abi ? (
          <>
            <p className="memory-lab__meta">Pointer size: <strong>{abi.ptrSize} bytes</strong></p>
            <div className="memory-lab__structs">
              {Object.entries(abi.structs ?? {}).map(([name, struct]) => (
                <details className="memory-lab__struct" key={name}>
                  <summary><strong>{name}</strong><span>{struct.size} bytes</span></summary>
                  <table>
                    <caption className="memory-lab__sr-only">{name} field offsets and sizes</caption>
                    <thead><tr><th scope="col">Field</th><th scope="col">Offset</th><th scope="col">Size</th></tr></thead>
                    <tbody>{Object.entries(struct.fields ?? {}).map(([field, offset]) => (
                      <tr key={field}><th scope="row">{field}</th><td>{offset} bytes</td><td>{struct.fieldSizes?.[field] === undefined ? unavailable : `${struct.fieldSizes[field]} bytes`}</td></tr>
                    ))}</tbody>
                  </table>
                </details>
              ))}
            </div>
          </>
        ) : <p className="memory-lab__unavailable" role="status">{unavailable} ABI layout.</p>}
      </section>

      <section className="memory-lab__section" aria-labelledby="memory-lab-allocation-title">
        <h3 id="memory-lab-allocation-title">Allocation evidence</h3>
        {!hasAddress ? (
          <p className="memory-lab__unavailable" role="status">{unavailable} Address; allocation cannot be matched.</p>
        ) : allocation ? (
          <dl className="memory-lab__facts">
            <div><dt>Block address</dt><dd>{addressLabel(allocation.address)}</dd></div>
            <div><dt>Size</dt><dd>{allocation.size} bytes</dd></div>
            <div><dt>Tag</dt><dd>{allocation.tag}</dd></div>
            <div><dt>Born</dt><dd>Step {allocation.born}</dd></div>
            <div><dt>Freed</dt><dd>{allocation.freed ? `Step ${allocation.freed}` : "Not recorded as freed"}</dd></div>
          </dl>
        ) : <p className="memory-lab__unavailable" role="status">No supplied allocation block matches {addressLabel(address)}.</p>}
      </section>

      <section className="memory-lab__section" aria-labelledby="memory-lab-bytes-title">
        <h3 id="memory-lab-bytes-title">Byte data</h3>
        {hasBytes ? bytes!.length ? (
          <ol className="memory-lab__bytes" aria-label="Supplied bytes">
            {bytes!.map((byte, index) => <li key={index}><span>+{index.toString(16).padStart(4, "0")}</span><code>{Number.isInteger(byte) && byte >= 0 && byte <= 255 ? byte.toString(16).padStart(2, "0").toUpperCase() : "??"}</code></li>)}
          </ol>
        ) : <p className="memory-lab__unavailable">No bytes supplied (empty byte data).</p> : <p className="memory-lab__unavailable" role="status">{unavailable} Byte data.</p>}
      </section>
    </section>
  );
}

export default MemoryLab;
