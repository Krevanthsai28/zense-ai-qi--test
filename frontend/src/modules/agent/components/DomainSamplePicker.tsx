"use client";

import {
  GraduationCap,
  Globe,
  Landmark,
  Plane,
  ShoppingBag,
  Stethoscope,
  UtensilsCrossed,
  Radio,
  Warehouse,
  type LucideIcon,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export type ProductDomainId =
  | "ecommerce"
  | "banking"
  | "healthcare"
  | "travel"
  | "edtech"
  | "food-delivery"
  | "telecom"
  | "mcs"
  | "wms";

interface ProductDomain {
  id: ProductDomainId;
  label: string;
  description: string;
  Icon: LucideIcon;
  gradient: string;
}

export const PRODUCT_DOMAINS: ProductDomain[] = [
  {
    id: "ecommerce",
    label: "E-commerce",
    description: "Online retail & shopping",
    Icon: ShoppingBag,
    gradient: "from-blue-500 to-cyan-600",
  },
  {
    id: "banking",
    label: "Banking & Finance",
    description: "Payments, transfers, loans",
    Icon: Landmark,
    gradient: "from-emerald-500 to-teal-600",
  },
  {
    id: "healthcare",
    label: "Healthcare",
    description: "Patient & clinical workflows",
    Icon: Stethoscope,
    gradient: "from-rose-500 to-pink-600",
  },
  {
    id: "travel",
    label: "Travel & Hospitality",
    description: "Flights, hotels, bookings",
    Icon: Plane,
    gradient: "from-amber-500 to-orange-600",
  },
  {
    id: "edtech",
    label: "EdTech",
    description: "Courses & online learning",
    Icon: GraduationCap,
    gradient: "from-purple-500 to-violet-600",
  },
  {
    id: "food-delivery",
    label: "Food Delivery",
    description: "Restaurants & orders",
    Icon: UtensilsCrossed,
    gradient: "from-red-500 to-orange-600",
  },
  {
    id: "telecom",
    label: "Telecom",
    description: "Quotes, billing & network services",
    Icon: Radio,
    gradient: "from-violet-500 to-purple-600",
  },
  {
    id: "mcs",
    label: "Cargo & Logistics",
    description: "Freight, cargo tracking & logistics platforms",
    Icon: Globe,
    gradient: "from-sky-500 to-indigo-600",
  },
  {
    id: "wms",
    label: "Warehouse Management",
    description: "Inbound receiving, inventory & Oracle WMS",
    Icon: Warehouse,
    gradient: "from-teal-500 to-emerald-600",
  },
];

interface DomainSamplePickerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (storyText: string) => void;
  samples: Record<ProductDomainId, string>;
  title?: string;
  description?: string;
  /** If provided, only these domains are shown */
  domainFilter?: ProductDomainId[];
}

export function DomainSamplePicker({
  open,
  onOpenChange,
  onSelect,
  samples,
  title = "Pick a product domain",
  description = "Select a domain to load a matching sample user story into the input.",
  domainFilter,
}: DomainSamplePickerProps) {
  const handlePick = (id: ProductDomainId) => {
    const sample = samples[id];
    if (!sample) return;
    onSelect(sample);
    onOpenChange(false);
  };

  const visibleDomains = domainFilter
    ? PRODUCT_DOMAINS.filter((d) => domainFilter.includes(d.id))
    : PRODUCT_DOMAINS;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-2">
          {visibleDomains.map(({ id, label, description: desc, Icon, gradient }) => (
            <button
              key={id}
              type="button"
              onClick={() => handlePick(id)}
              className="group flex flex-col items-start gap-3 rounded-xl border border-border bg-card p-4 text-left transition-all hover:border-primary/50 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-primary/50"
            >
              <div
                className={cn(
                  "w-11 h-11 rounded-xl bg-gradient-to-br flex items-center justify-center shadow-sm transition-transform group-hover:scale-105",
                  gradient,
                )}
              >
                <Icon className="w-5 h-5 text-white" />
              </div>
              <div className="space-y-0.5">
                <p className="text-sm font-semibold text-foreground">{label}</p>
                <p className="text-xs text-muted-foreground">{desc}</p>
              </div>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
