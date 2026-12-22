type UsbInterface = {
  interfaceNumber: number;
  alternate: {
    interfaceClass: number;
    endpoints: {direction: string; type: string; endpointNumber: number}[];
  };
};

type Printer = {
  configuration: {interfaces: UsbInterface[]} | null;
  open(): Promise<void>;
  selectConfiguration(value: number): Promise<void>;
  claimInterface(id: number): Promise<void>;
  releaseInterface(id: number): Promise<void>;
  transferOut(endpoint: number, bytes: Uint8Array): Promise<{status: string; bytesWritten: number}>;
  close(): Promise<void>;
};

export type PrinterUsb = {
  requestDevice(options: {filters: {classCode: number}[]}): Promise<Printer>;
};

let busy = false;

export async function sendToPrinter(usb: PrinterUsb | undefined, bytes: Uint8Array, authorize?: () => Promise<boolean>) {
  if (!usb) throw new Error("Direct USB is unavailable here. Use system printing instead.");
  if (busy) throw new Error("Another print request is in progress.");
  busy = true;
  let device: Printer | undefined;
  let claimed: number | undefined;
  let writing = false;
  try {
    device = await usb.requestDevice({filters: [{classCode: 7}]});
    await device.open();
    if (!device.configuration) await device.selectConfiguration(1);
    const ports = device.configuration?.interfaces.flatMap(port =>
      port.alternate.interfaceClass === 7
        ? port.alternate.endpoints.filter(e => e.type === "bulk" && e.direction === "out")
            .map(e => ({id: port.interfaceNumber, endpoint: e.endpointNumber}))
        : []
    );
    if (ports?.length !== 1) throw new Error();
    const {id, endpoint} = ports[0];
    await device.claimInterface(id);
    claimed = id;
    if (authorize && !await authorize()) throw new Error("Reopen the receipt and try again.");
    writing = true;
    const result = await device.transferOut(endpoint, bytes);
    if (result.status !== "ok" || result.bytesWritten !== bytes.length) throw new Error();
  } catch (error) {
    if (writing) throw new Error("Print may be incomplete. Check the paper before trying again.");
    if (!device && error instanceof DOMException && error.name === "NotFoundError")
      throw new Error("Printer selection cancelled.");
    if (claimed !== undefined) throw new Error("Reopen the receipt and try again.");
    throw new Error("Cannot access this USB printer. Check the connection or use system printing.");
  } finally {
    try {
      if (device && claimed !== undefined) await device.releaseInterface(claimed);
    } catch { /* Already disconnected. Never resend. */ }
    try { await device?.close(); } catch { /* Already disconnected. */ }
    busy = false;
  }
}
