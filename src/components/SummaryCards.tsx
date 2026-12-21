import { TrendingUp, TrendingDown, Target, Wallet } from "lucide-react";
import { formatCurrencyFull } from "@/lib/format";
import { cn } from "@/lib/utils";

interface SummaryCardsProps {
  planIncome: number;
  planExpense: number;
  actualIncome: number;
  actualExpense: number;
  periodLabel?: string;
  isPeriodFiltered?: boolean;
  hasActualRows?: boolean;
}

export function SummaryCards({
  planIncome,
  planExpense,
  actualIncome,
  actualExpense,
  periodLabel = "ทุกเดือน",
  isPeriodFiltered = false,
  hasActualRows = true,
}: SummaryCardsProps) {
  const cards = [
    {
      title: "แผนรายรับ",
      subtitle: "งบประมาณทั้งปี",
      value: planIncome,
      icon: Target,
      color: "text-emerald-700",
      bgColor: "bg-emerald-500/15",
      accentColor: "bg-emerald-600",
    },
    {
      title: "แผนรายจ่าย",
      subtitle: "งบประมาณทั้งปี",
      value: planExpense,
      icon: Wallet,
      color: "text-orange-600",
      bgColor: "bg-orange-500/15",
      accentColor: "bg-orange-500",
    },
    {
      title: isPeriodFiltered ? "รายรับจริง" : "รายรับสะสม",
      subtitle: periodLabel,
      value: hasActualRows ? actualIncome : null,
      icon: TrendingUp,
      color: "text-emerald-500",
      bgColor: "bg-emerald-500/10",
      accentColor: "bg-emerald-400",
    },
    {
      title: isPeriodFiltered ? "รายจ่ายจริง" : "รายจ่ายสะสม",
      subtitle: periodLabel,
      value: hasActualRows ? actualExpense : null,
      icon: TrendingDown,
      color: "text-orange-400",
      bgColor: "bg-orange-500/10",
      accentColor: "bg-orange-400",
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <div
            key={card.title}
            className={cn(
              "glass-card group relative overflow-hidden p-5 transition-all duration-200",
              "hover:shadow-lg hover:shadow-black/10 hover:scale-[1.01]"
            )}
          >
            <div className="flex items-start justify-between">
              <div className="flex-1">
                <div>
                  <p className="text-sm font-bold tracking-tight text-foreground">
                    {card.title}
                  </p>
                </div>
                <p className="mt-1 text-xs font-medium text-muted-foreground">
                  {card.subtitle}
                </p>
                <p className="mt-2 text-3xl font-bold tracking-tight text-foreground">
                  {card.value === null ? "—" : formatCurrencyFull(card.value)}
                </p>
              </div>
              <div
                className={cn(
                  "flex size-10 shrink-0 items-center justify-center rounded-xl transition-colors",
                  card.bgColor
                )}
              >
                <Icon className={cn("size-5", card.color)} />
              </div>
            </div>
            {/* Accent bar */}
            <div
              className={cn(
                "absolute bottom-0 left-0 h-[2px] w-full opacity-50 transition-opacity group-hover:opacity-100",
                card.accentColor
              )}
            />
          </div>
        );
      })}
    </div>
  );
}
