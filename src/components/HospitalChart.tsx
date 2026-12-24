import { useEffect, useRef } from 'react';
import Chart, { type ChartConfiguration, type ChartType } from 'chart.js/auto';
import { COLOR_PALETTES, useTheme } from '../lib/theme';

interface HospitalChartProps {
  type: ChartType;
  labels: string[];
  datasets: Array<{
    label: string;
    data: number[];
    backgroundColor?: string | string[];
    borderColor?: string | string[];
    borderWidth?: number;
    tension?: number;
    fill?: boolean;
  }>;
  ariaLabel: string;
  height?: number;
}

export function HospitalChart({
  type,
  labels,
  datasets,
  ariaLabel,
  height = 240,
}: HospitalChartProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart | null>(null);
  const { theme, palette } = useTheme();
  const isDark = theme === 'dark';
  const pal = COLOR_PALETTES.find((p) => p.id === palette) || COLOR_PALETTES[0];

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    if (chartRef.current) {
      chartRef.current.destroy();
    }

    const themedDatasets = datasets.map((ds, idx) => {
      if (type === 'doughnut') {
        if (Array.isArray(ds.backgroundColor)) {
          return {
            ...ds,
            backgroundColor: [pal.chartPrimary, ...ds.backgroundColor.slice(1)],
            borderColor: isDark ? '#0f172a' : '#ffffff',
            borderWidth: 2,
          };
        }
        return ds;
      }
      // Shift the primary blue/sky series to match the active color theme
      if (
        idx === 0 &&
        (ds.backgroundColor === '#0284c7' || ds.backgroundColor === '#2563eb' || ds.backgroundColor === '#0f172a')
      ) {
        return {
          ...ds,
          backgroundColor: pal.chartPrimary,
          borderColor: ds.borderColor ? pal.chartPrimary : ds.borderColor,
        };
      }
      return ds;
    });

    const legendColor = isDark ? '#e2e8f0' : '#334155';
    const tickColor = isDark ? '#cbd5e1' : '#475569';
    const gridColor = isDark ? 'rgba(148, 163, 184, 0.2)' : '#e2e8f0';

    const config: ChartConfiguration = {
      type,
      data: {
        labels,
        datasets: themedDatasets,
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            display: datasets.length > 1 || type === 'doughnut',
            position: 'bottom',
            labels: {
              boxWidth: 10,
              font: { family: 'DM Sans, sans-serif', size: 12 },
              color: legendColor,
            },
          },
          tooltip: {
            backgroundColor: isDark ? '#1e293b' : '#0f172a',
            titleColor: '#f8fafc',
            bodyColor: '#e2e8f0',
            borderColor: isDark ? '#475569' : 'transparent',
            borderWidth: isDark ? 1 : 0,
            titleFont: { family: 'DM Sans, sans-serif', size: 12 },
            bodyFont: { family: 'DM Sans, sans-serif', size: 12 },
            padding: 10,
          },
        },
        scales:
          type === 'doughnut'
            ? undefined
            : {
                x: {
                  grid: { display: false },
                  ticks: { color: tickColor, font: { size: 11 } },
                },
                y: {
                  beginAtZero: true,
                  ticks: {
                    color: tickColor,
                    font: { size: 11 },
                    precision: 0,
                  },
                  grid: { color: gridColor },
                },
              },
      },
    };

    chartRef.current = new Chart(canvas, config);

    return () => {
      if (chartRef.current) {
        chartRef.current.destroy();
        chartRef.current = null;
      }
    };
  }, [type, labels, datasets, isDark, pal.chartPrimary]);

  return (
    <div style={{ height }} className="relative w-full">
      <canvas ref={canvasRef} role="img" aria-label={ariaLabel} />
    </div>
  );
}
