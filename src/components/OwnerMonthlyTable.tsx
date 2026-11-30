import { useState } from "react";
import { DataTable, type DataTableColumn } from "@/components/DataTable";

const pageSize = 6;

export function OwnerMonthlyTable<T>({
  rows,
  columns,
  rowKey,
}: {
  rows: T[];
  columns: DataTableColumn<T>[];
  rowKey: (row: T) => string;
}) {
  const [requestedPage, setPage] = useState(1);
  const page = Math.min(requestedPage, Math.max(1, Math.ceil(rows.length / pageSize)));
  return (
    <DataTable
      rows={rows.slice((page - 1) * pageSize, page * pageSize)}
      columns={columns}
      rowKey={rowKey}
      {...(rows.length ? { page } : {})}
      pageSize={pageSize}
      total={rows.length}
      onPageChange={setPage}
      className="rounded-none border-0 bg-transparent shadow-none"
      emptyMessage="No approved monthly results for this period."
    />
  );
}
