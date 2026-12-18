import { ShiftReportNotifications } from "../../../../components/dashboard/ShiftReportNotifications";

export const metadata = { title: "Till close report" };

export default function ShiftReportPage({ params }: { params: { shiftId: string } }) {
  return <ShiftReportNotifications shiftId={params.shiftId} />;
}
