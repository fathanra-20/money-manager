import {
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export interface CashflowChartPoint {
  label: string;
  balance: number;
}

export interface CashflowChartProps {
  points: CashflowChartPoint[];
}

export function CashflowChart({ points }: CashflowChartProps) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart
        data={points}
        margin={{ top: 12, right: 4, bottom: 0, left: -18 }}
      >
        <defs>
          <linearGradient id="balanceFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#3158d4" stopOpacity={0.18} />
            <stop offset="100%" stopColor="#3158d4" stopOpacity={0} />
          </linearGradient>
        </defs>
        <XAxis
          dataKey="label"
          axisLine={false}
          tickLine={false}
          tick={{ fill: "#8a9099", fontSize: 12 }}
        />
        <YAxis
          axisLine={false}
          tickLine={false}
          tick={{ fill: "#8a9099", fontSize: 12 }}
          tickFormatter={(value) => `${value}jt`}
        />
        <Tooltip formatter={(value) => [`Rp ${value} juta`, "Saldo"]} />
        <Area
          type="monotone"
          dataKey="balance"
          stroke="#3158d4"
          strokeWidth={2.5}
          fill="url(#balanceFill)"
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export default CashflowChart;
