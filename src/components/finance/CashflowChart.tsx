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

  const strokeColor = isDark ? "#6b95ff" : "#2352c4";
  const tickColor = isDark ? "#8c96aa" : "#7a756c";
  const tooltipBg = isDark ? "#181d29" : "#ffffff";
  const tooltipBorder = isDark ? "rgba(255, 255, 255, 0.12)" : "#e6e1d7";
  const tooltipText = isDark ? "#f2f4f8" : "#15181e";

  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart
        data={points}
        margin={{ top: 14, right: 6, bottom: 0, left: -16 }}
      >
        <defs>
          <linearGradient id="balanceFill" x1="0" y1="0" x2="0" y2="1">
            <stop
              offset="0%"
              stopColor={strokeColor}
              stopOpacity={isDark ? 0.28 : 0.18}
            />
            <stop offset="100%" stopColor={strokeColor} stopOpacity={0} />
          </linearGradient>
        </defs>
        <XAxis
          dataKey="label"
          axisLine={false}
          tickLine={false}
          tick={{ fill: tickColor, fontSize: 12 }}
        />
        <YAxis
          axisLine={false}
          tickLine={false}
          tick={{ fill: tickColor, fontSize: 12 }}
          tickFormatter={(value) => `${value}jt`}
        />
        <Tooltip
          contentStyle={{
            backgroundColor: tooltipBg,
            border: `1px solid ${tooltipBorder}`,
            borderRadius: "10px",
            boxShadow: isDark
              ? "0 14px 32px rgba(0, 0, 0, 0.45)"
              : "0 10px 24px rgba(21, 24, 30, 0.08)",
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
