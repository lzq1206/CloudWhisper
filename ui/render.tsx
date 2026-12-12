import React from "react";
import { writeFileSync } from "node:fs";
import { renderToString, renderToStaticMarkup } from "react-dom/server";
import {
  Satellite,
  ChartNoAxesCombined,
  CalendarDays,
  CircleHelp,
  Layers,
  ScanLine,
  ChevronLeft,
  ChevronRight,
  MapPin,
  SlidersHorizontal,
  Cloud,
  Focus,
  Expand,
  Shrink,
} from "lucide-react";
import CtaFooter from "./CtaFooter";
const icons = {
  Satellite,
  ChartNoAxesCombined,
  CalendarDays,
  CircleHelp,
  Layers,
  ScanLine,
  ChevronLeft,
  ChevronRight,
  MapPin,
  SlidersHorizontal,
  Cloud,
  Focus,
  Expand,
  Shrink,
};
writeFileSync(
  ".ui/icons.json",
  JSON.stringify(
    Object.fromEntries(
      Object.entries(icons).map(([name, Icon]) => [
        name,
        renderToStaticMarkup(
          <Icon size={18} strokeWidth={1.7} aria-hidden="true" />,
        ),
      ]),
    ),
  ),
);
writeFileSync(".ui/footer.html", renderToString(<CtaFooter />));
