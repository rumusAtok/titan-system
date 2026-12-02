'use client';

import { BarChart, LineChart, PieChart } from 'echarts/charts';
import { GridComponent, LegendComponent, MarkLineComponent, TooltipComponent } from 'echarts/components';
import * as echarts from 'echarts/core';
import { CanvasRenderer } from 'echarts/renderers';
import { useEffect, useRef } from 'react';

echarts.use([LineChart, BarChart, PieChart, GridComponent, TooltipComponent, LegendComponent, MarkLineComponent, CanvasRenderer]);

/** One accent leads (the series that matters); the rest are neutral steps of the graphite ramp. */
export const PALETTE = ['#2f5fd0', '#6e6e73', '#a1a1a6', '#c8c8cc', '#3f3f43', '#85858b', '#d4d4d6', '#262628'];
const MUTED = '#6e6e73';
const GRID_LINE = '#ededee';
const AXIS_LINE = '#d4d4d6';

function fonts(): { sans: string; mono: string } {
  if (typeof document === 'undefined') return { sans: 'sans-serif', mono: 'monospace' };
  const css = getComputedStyle(document.documentElement);
  return { sans: getComputedStyle(document.body).fontFamily, mono: css.getPropertyValue('--font-mono').trim() || 'monospace' };
}

/** House style for every axis: muted mono labels, hairline grid, no tick marks. */
function axis(base: Record<string, unknown> | Record<string, unknown>[] | undefined, mono: string) {
  const style = (a: Record<string, unknown>) => ({
    axisLine: { lineStyle: { color: AXIS_LINE } },
    axisTick: { show: false },
    splitLine: { lineStyle: { color: GRID_LINE } },
    nameTextStyle: { color: MUTED, fontFamily: mono, fontSize: 11 },
    ...a,
    axisLabel: { color: MUTED, fontFamily: mono, fontSize: 11, ...((a.axisLabel as object) ?? {}) },
  });
  if (!base) return undefined;
  return Array.isArray(base) ? base.map(style) : style(base);
}

/**
 * Thin Apache ECharts wrapper. `label` is the accessible name of the chart;
 * the figures behind every chart are also available as text or tables on the page.
 */
export function Chart({ option, height = 280, label }: { option: echarts.EChartsCoreOption; height?: number; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);

  useEffect(() => {
    if (!ref.current) return;
    const instance = echarts.init(ref.current);
    chart.current = instance;
    const observer = new ResizeObserver(() => instance.resize());
    observer.observe(ref.current);
    return () => {
      observer.disconnect();
      instance.dispose();
      chart.current = null;
    };
  }, []);

  useEffect(() => {
    const { sans, mono } = fonts();
    const o = option as Record<string, any>;
    chart.current?.setOption(
      {
        color: PALETTE,
        textStyle: { fontFamily: sans, color: '#525252' },
        ...o,
        ...(o.xAxis ? { xAxis: axis(o.xAxis, mono) } : {}),
        ...(o.yAxis ? { yAxis: axis(o.yAxis, mono) } : {}),
        ...(o.tooltip ? { tooltip: { backgroundColor: '#ffffff', borderColor: AXIS_LINE, textStyle: { color: '#171717', fontFamily: sans, fontSize: 12 }, ...o.tooltip } } : {}),
        ...(o.legend ? { legend: { icon: 'circle', itemWidth: 8, itemHeight: 8, textStyle: { color: MUTED, fontSize: 12 }, ...o.legend } } : {}),
      },
      { notMerge: true },
    );
  }, [option]);

  // The accessible name lives on the wrapper; the canvas ECharts draws into is presentational.
  return (
    <div role="img" aria-label={label}>
      <div ref={ref} aria-hidden="true" style={{ height, width: '100%' }} />
    </div>
  );
}
