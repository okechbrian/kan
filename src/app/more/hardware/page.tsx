import { CashDrawer } from "../../../components/CashDrawer";
import { ThermalPrint } from "../../../components/ThermalPrint";
import { ScannerCheck } from "./ScannerCheck";
import Link from "next/link";
import { StatusBadge } from "../../../components/site/StatusBadge";

export const metadata = { title: "Hardware" };

const DEVICES = [
  {
    name: "Barcode / QR scanner",
    control: <ScannerCheck />,
    state: "now" as const,
    detail:
      "Connect a USB or Bluetooth scanner in keyboard mode. Set it to send Enter after each code. On Sell, tap Find item or scan barcode. Scan a product barcode or a QR code containing its SKU. You can always tap an item instead.",
  },
  {
    name: "Thermal receipt printer",
    control: <ThermalPrint />,
    state: "now" as const,
    detail:
      "Connect a compatible USB printer and print a test slip. Check all 42 digits fit on one line. From a receipt, choose Print via USB or use Print receipt for an installed printer. Selling works without a printer.",
  },
  {
    name: "Cash drawer",
    control: <CashDrawer />,
    state: "now" as const,
    detail:
      "Connect a compatible pin 2 drawer to the ESC/POS printer. Choose that USB printer when prompted. After a cash sale, open the drawer from Sell before starting another basket. Without a sale, sign in as owner and confirm your PIN here. After five failed attempts, wait 30 seconds.",
  },
  {
    name: "POS touchscreen",
    control: <Link href="/pos" className="btn-secondary mt-3 min-h-12 w-full">Open register</Link>,
    state: "now" as const,
    detail:
      "On a touchscreen, maximize the till in landscape. Wide screens show the basket beside products and a keypad for opening cash, payment and closing. Check offline readiness in Install Kan before disconnecting.",
  },
];

export default function HardwarePage() {
  return (
    <main className="mx-auto min-h-screen max-w-[420px] bg-cream p-4 pb-20">
      <header className="mb-5 flex items-center gap-3">
        <Link href="/more" className="min-h-11 text-sm font-semibold text-kan">
          ← More
        </Link>
        <h1 className="text-lg font-bold">Hardware</h1>
      </header>
      <p className="mb-4 text-xs text-ink/50">
        No device is required to sell. Hardware is optional and only speeds up a busy
        counter.
      </p>
      <div className="space-y-3">
        {DEVICES.map((device) => (
          <section key={device.name} className="card">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold">{device.name}</h2>
              <StatusBadge state={device.state} />
            </div>
            <p className="mt-2 text-sm leading-relaxed text-ink/60">{device.detail}</p>
            {device.control}
          </section>
        ))}
      </div>
    </main>
  );
}
