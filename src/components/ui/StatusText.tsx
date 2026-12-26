import { CheckCircle2, Clock, XCircle, Truck, Package } from 'lucide-react';
import { formatLabel } from '../../lib/format.ts';

export function StatusText({ value }: { value: string }) {
  const v = value.toLowerCase();

  let colorClass = 'text-[#64615B]';
  let Icon = Clock;

  if (v === 'paid' || v === 'completed' || v === 'active') {
    colorClass = 'text-[#1E6B43]';
    Icon = CheckCircle2;
  } else if (v === 'shipped') {
    colorClass = 'text-[#172B45]';
    Icon = Truck;
  } else if (v === 'processing') {
    colorClass = 'text-[#795548]';
    Icon = Package;
  } else if (v === 'expired' || v === 'failed' || v === 'cancelled' || v === 'inactive') {
    colorClass = 'text-[#A83232]';
    Icon = XCircle;
  } else if (v === 'pending' || v === 'new') {
    colorClass = 'text-[#9A631A]';
    Icon = Clock;
  }

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${colorClass}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span>{formatLabel(value)}</span>
    </span>
  );
}
