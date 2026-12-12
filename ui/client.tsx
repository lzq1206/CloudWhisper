import React from "react";
import { hydrateRoot } from "react-dom/client";
import CtaFooter from "./CtaFooter";
hydrateRoot(document.getElementById("cta")!, <CtaFooter />);
