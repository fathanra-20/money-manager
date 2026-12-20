import {
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useTheme } from "../../lib/themeContext";

export interface CashflowChartPoint {
  label: string;
  balance: number;
}

export interface CashflowChartProps {
  points: CashflowChartPoint[];
}

export function CashflowChart({ points }: CashflowChartProps) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";

  const strokeColor = isDark ? "#5b8cff" : "#2352c4";
  const tickColor = isDark ? "#a8b0c2" : "#5a6270";
  const tooltipBg = isDark
    ? "rgba(20, 25, 36, 0.88)"
    : "rgba(255, 255, 255, 0.88)";
  const tooltipBorder = isDark
    ? "rgba(255, 255, 255, 0.16)"
    : "rgba(255, 255, 255, 0.72)";
  const tooltipText = isDark ? "#f1f5f9" : "#191c22";

  const hasNonZeroBalance = points.some((point) => Number(point.balance) !== 0);

  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart
        data={points}
        margin={{ top: 14, right: 12, bottom: 8, left: 4 }}
      >
        <defs>
          <linearGradient id="balanceFill" x1="0" y1="0" x2="0" y2="1">
            <stop
              offset="0%"
              stopColor={strokeColor}
              stopOpacity={isDark ? 0.34 : 0.22}
            />
            <stop offset="100%" stopColor={strokeColor} stopOpacity={0} />
          </linearGradient>
        </defs>
        <XAxis
          dataKey="label"
          axisLine={false}
          tickLine={false}
          tickMargin={10}
          padding={{ left: 10, right: 6 }}
          tick={{ fill: tickColor, fontSize: 11.5 }}
        />
        <YAxis
          width={48}
          axisLine={false}
          tickLine={false}
          tickMargin={8}
          domain={hasNonZeroBalance ? ["auto", "auto"] : [0, 1]}
          ticks={hasNonZeroBalance ? undefined : [0]}
          tick={{ fill: tickColor, fontSize: 11.5 }}
          tickFormatter={(value) => `${value}jt`}
        />
        <Tooltip
          contentStyle={{
            backgroundColor: tooltipBg,
            backdropFilter: "blur(18px) saturate(180%)",
            WebkitBackdropFilter: "blur(18px) saturate(180%)",
            border: `1px solid ${tooltipBorder}`,
            borderRadius: "14px",
            boxShadow: isDark
              ? "0 16px 40px -10px rgba(0, 0, 0, 0.65)"
              : "0 12px 32px -8px rgba(15, 23, 42, 0.16)",
            color: tooltipText,
            fontSize: "12px",
          }}
          labelStyle={{
            color: tickColor,
            fontWeight: 700,
            marginBottom: "4px",
          }}
          itemStyle={{
            color: tooltipText,
            fontWeight: 700,
          }}
          formatter={(value) => [`Rp ${value} juta`, "Saldo"]}
        />
        <Area
          type="monotone"
          dataKey="balance"
          stroke={strokeColor}
          strokeWidth={2.5}
          fill="url(#balanceFill)"
          activeDot={{
            r: 5,
            fill: strokeColor,
            stroke: isDark ? "#131720" : "#ffffff",
            strokeWidth: 2,
          }}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export default CashflowChart;
