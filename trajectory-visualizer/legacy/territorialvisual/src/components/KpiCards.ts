"use strict";

import { KpiMetric } from "../models/dataParser";

export class KpiCards {
    private container: HTMLElement;

    constructor(container: HTMLElement) {
        this.container = container;
    }

    // metric.previousValue arrive déjà calculé côté modèle (mesure DAX
    // DATEADD/SAMEPERIODLASTYEAR) — pas d'historique à gérer ici.
    public render(metrics: KpiMetric[], customLabels: string[] = []) {
        const existingCards = Array.from(
            this.container.querySelectorAll<HTMLElement>(".kpi-card")
        );
        const needRebuild = existingCards.length !== metrics.length;

        if (needRebuild) {
            this.container.replaceChildren();
        }

        metrics.forEach((metric, index) => {
            const label = customLabels[index] || metric.label;
            const prevValue = metric.previousValue;
            const hasChange = prevValue !== undefined && prevValue !== metric.value;
            const isIncrease = hasChange && metric.value > prevValue!;

            // Taux de variation vs. l'année précédente ; sert à la fois à
            // dimensionner la flèche et au texte entre parenthèses à côté.
            const changeRate = hasChange && prevValue !== 0
                ? (metric.value - prevValue!) / Math.abs(prevValue!)
                : null;

            // La tendance (hausse/baisse) est uniquement portée par la flèche ;
            // le chiffre lui-même ne devient rouge que s'il est négatif.
            const valueClass = metric.value < 0 ? "kpi-value kpi-value--negative" : "kpi-value";

            const startValue = prevValue !== undefined ? prevValue : metric.value;

            if (!needRebuild && existingCards[index]) {
                // In-place update — existing card stays visible, no blank flash
                const card = existingCards[index];

                const valueEl = card.querySelector<HTMLElement>(".kpi-value");
                if (valueEl) {
                    valueEl.className = valueClass;
                    this.animateCounter(valueEl, startValue, metric.value, metric.isPercentage);
                }

                const valueRow = card.querySelector<HTMLElement>(".kpi-value-row");
                this.updateTrend(valueRow, hasChange, isIncrease, changeRate);

                const labelEl = card.querySelector<HTMLElement>(".kpi-label");
                if (labelEl) labelEl.textContent = label;
            } else {
                // Full build — first render or card count changed
                const card = document.createElement("div");
                card.className = "kpi-card kpi-card--visible";

                const valueRow = document.createElement("div");
                valueRow.className = "kpi-value-row";

                const valueEl = document.createElement("div");
                valueEl.className = valueClass;
                this.animateCounter(valueEl, startValue, metric.value, metric.isPercentage);
                valueRow.appendChild(valueEl);

                this.updateTrend(valueRow, hasChange, isIncrease, changeRate);

                const labelEl = document.createElement("div");
                labelEl.className = "kpi-label";
                labelEl.textContent = label;

                card.appendChild(valueRow);
                card.appendChild(labelEl);
                this.container.appendChild(card);
            }
        });
    }

    // Ajoute/actualise/retire la flèche et le taux entre parenthèses affichés
    // à côté de la valeur. La taille de la flèche grandit avec l'ampleur du
    // changement (bornée pour rester lisible).
    private updateTrend(
        valueRow: HTMLElement | null | undefined,
        hasChange: boolean,
        isIncrease: boolean,
        changeRate: number | null
    ): void {
        if (!valueRow) return;

        let arrow  = valueRow.querySelector<HTMLElement>(".kpi-arrow");
        let rateEl = valueRow.querySelector<HTMLElement>(".kpi-rate");

        if (!hasChange) {
            arrow?.remove();
            rateEl?.remove();
            return;
        }

        if (!arrow) {
            arrow = document.createElement("span");
            valueRow.appendChild(arrow);
        }
        arrow.className = isIncrease ? "kpi-arrow kpi-arrow--up" : "kpi-arrow kpi-arrow--down";
        arrow.textContent = isIncrease ? "▲" : "▼";
        arrow.style.fontSize = `${this.arrowSize(changeRate)}px`;

        if (changeRate !== null) {
            if (!rateEl) {
                rateEl = document.createElement("span");
                valueRow.appendChild(rateEl);
            }
            const sign = changeRate >= 0 ? "+" : "";
            rateEl.className   = isIncrease ? "kpi-rate kpi-rate--up" : "kpi-rate kpi-rate--down";
            rateEl.textContent = `(${sign}${(changeRate * 100).toFixed(1)}%)`;
        } else {
            // Pas de taux calculable (année précédente à 0) — on garde la
            // flèche mais on n'affiche pas de pourcentage trompeur.
            rateEl?.remove();
        }
    }

    // Taille de flèche en px, croît avec |changeRate| (fraction, ex: 0.05 = 5%).
    private arrowSize(changeRate: number | null): number {
        const MIN = 13, MAX = 26, SCALE = 40;
        if (changeRate === null) return MIN;
        return Math.min(MAX, MIN + Math.abs(changeRate) * SCALE);
    }

    private animateCounter(
        el: HTMLElement,
        from: number,
        to: number,
        isPercentage: boolean
    ) {
        const steps = 30;
        let step = 0;
        const timer = setInterval(() => {
            step++;
            const current = from + (to - from) * (step / steps);
            el.textContent = this.formatValue(current, isPercentage);
            if (step >= steps) {
                clearInterval(timer);
                el.textContent = this.formatValue(to, isPercentage);
            }
        }, 600 / steps);
    }

    private formatValue(value: number, isPercentage: boolean): string {
    if (isPercentage) {
        // Si la valeur est déjà en % (ex: 2.43), pas besoin de × 100
        // Si la valeur est en décimal (ex: 0.0243), on × 100
        const displayed = Math.abs(value) < 1 ? value * 100 : value;
        // Pas de signe affiché — le rouge (voir valueClass) suffit à indiquer le négatif
        return Math.abs(displayed).toFixed(2) + " %";
    }
    if (Math.abs(value) >= 1000000) return (value / 1000000).toFixed(2) + " M";
    if (Math.abs(value) >= 1000) return (value / 1000).toFixed(1) + " k";
    return value.toFixed(2);
}
}
