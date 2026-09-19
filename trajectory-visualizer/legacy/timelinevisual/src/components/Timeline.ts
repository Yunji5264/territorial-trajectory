"use strict";

export interface TimelineOptions {
    years: number[];
    selectedYear: number;
    onYearClick: (year: number) => void;
}

export class Timeline {
    private container: HTMLElement;
    private playTimer: number | null = null;
    private isPlaying: boolean = false;

    constructor(container: HTMLElement) {
        this.container = container;
    }

    public render(options: TimelineOptions) {
        while (this.container.firstChild) {
            this.container.removeChild(this.container.firstChild);
        }

        const { years, selectedYear, onYearClick } = options;
        if (years.length === 0) return;

        const min = years[0];
        const max = years[years.length - 1];

        // Ligne du haut : label année + bouton play
        const topRow = document.createElement("div");
        topRow.className = "tl-top-row";

        const yearLabel = document.createElement("div");
        yearLabel.className = "tl-year-label";
        yearLabel.textContent = String(selectedYear);

        const playBtn = document.createElement("button");
        playBtn.className = this.isPlaying ? "tl-play-btn tl-play-btn--playing" : "tl-play-btn";
        playBtn.textContent = this.isPlaying ? "■" : "▶";
        playBtn.title = this.isPlaying ? "Pause" : "Lecture automatique";

        topRow.appendChild(yearLabel);
        topRow.appendChild(playBtn);

        // Slider
        const slider = document.createElement("input");
        slider.type = "range";
        slider.min = String(min);
        slider.max = String(max);
        slider.value = String(selectedYear);
        slider.step = "1";
        slider.className = "tl-slider";

        // Etiquettes min/max
        const labelsRow = document.createElement("div");
        labelsRow.className = "tl-labels-row";

        const minLabel = document.createElement("span");
        minLabel.textContent = String(min);
        minLabel.className = "tl-edge-label";

        const maxLabel = document.createElement("span");
        maxLabel.textContent = String(max);
        maxLabel.className = "tl-edge-label";

        labelsRow.appendChild(minLabel);
        labelsRow.appendChild(maxLabel);

        // Logique slider
        slider.oninput = () => {
            // Dès que l'utilisateur touche le slider, stopper la lecture
            if (this.isPlaying) {
                this.stopPlay();
                playBtn.textContent = "▶";
                playBtn.className = "tl-play-btn";
            }
            const val = Number(slider.value);
            const closest = years.reduce((a, b) =>
                Math.abs(b - val) < Math.abs(a - val) ? b : a
            );
            yearLabel.textContent = String(closest);
        };

        slider.onchange = () => {
            const val = Number(slider.value);
            const closest = years.reduce((a, b) =>
                Math.abs(b - val) < Math.abs(a - val) ? b : a
            );
            slider.value = String(closest);
            onYearClick(closest);
        };

        // Logique bouton play
        playBtn.onclick = () => {
            if (this.isPlaying) {
                this.stopPlay();
                playBtn.textContent = "▶";
                playBtn.className = "tl-play-btn";
            } else {
                // Si on est à la fin, recommencer depuis le début
                let currentYear = Number(slider.value);
                if (currentYear >= max) {
                    currentYear = min;
                    slider.value = String(min);
                    yearLabel.textContent = String(min);
                    onYearClick(min);
                }

                playBtn.textContent = "■";
                playBtn.className = "tl-play-btn tl-play-btn--playing";

                this.playTimer = window.setInterval(() => {
                    const current = Number(slider.value);
                    const currentIndex = years.indexOf(current);
                    const nextIndex = currentIndex + 1;

                    if (nextIndex >= years.length) {
                        // Arrivé à la fin, stopper
                        this.stopPlay();
                        playBtn.textContent = "▶";
                        playBtn.className = "tl-play-btn";
                        return;
                    }

                    const nextYear = years[nextIndex];
                    slider.value = String(nextYear);
                    yearLabel.textContent = String(nextYear);
                    onYearClick(nextYear);
                }, 5000);

                this.isPlaying = true;
            }
        };

        this.container.appendChild(topRow);
        this.container.appendChild(slider);
        this.container.appendChild(labelsRow);
    }

    private stopPlay() {
        if (this.playTimer !== null) {
            clearInterval(this.playTimer);
            this.playTimer = null;
        }
        this.isPlaying = false;
    }
}