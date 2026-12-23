
import {
    Chart as ChartJS,
    CategoryScale,
    LinearScale,
    PointElement,
    LineElement,
    BarElement,
    ArcElement,
    Tooltip,
    Legend,
    Filler,
    Title
} from 'chart.js';

import { Line, Doughnut, Bar } from 'react-chartjs-2';
import {
    formatVisitCount,
    scaleVisitCountsForChart
} from '../utils/visitCount';

ChartJS.register(
    CategoryScale,
    LinearScale,
    PointElement,
    LineElement,
    BarElement,
    ArcElement,
    Tooltip,
    Legend,
    Filler,
    Title
);


const getChartScaleTitle = (theme, scaleFactor) => ({
    display: scaleFactor > 1n,
    text: [
        `Visit counts divided by ${formatVisitCount(scaleFactor)} for chart display`,
        'Tooltips show exact visit counts'
    ],
    color: theme === 'dark' ? '#CBD5E1' : '#334155',
    font: {
        family: 'Inter',
        size: 11,
        weight: '500'
    },
    padding: {
        top: 0,
        bottom: 10
    }
});

// Shared chart options based on selected theme
const getChartOptions = (theme, scaleFactor = 1n) => {
    const isDark = theme === 'dark';

    const textColor = isDark ? '#CBD5E1' : '#334155';
    const mutedColor = isDark ? '#94A3B8' : '#64748B';
    const gridColor = isDark ? '#263650' : '#E2E8F0';
    const tooltipBackground = isDark ? '#17243A' : '#FFFFFF';
    const tooltipBorder = isDark ? '#334155' : '#CBD5E1';

    return {
        responsive: true,
        maintainAspectRatio: false,
        interaction: {
            intersect: false,
            mode: 'index'
        },
        animation: {
            duration: 700
        },
        plugins: {
            title: getChartScaleTitle(theme, scaleFactor),
            legend: {
                labels: {
                    color: textColor,
                    usePointStyle: true,
                    pointStyle: 'circle',
                    padding: 20,
                    font: {
                        family: 'Inter',
                        size: 12
                    }
                }
            },
            tooltip: {
                backgroundColor: tooltipBackground,
                titleColor: textColor,
                bodyColor: textColor,
                borderColor: tooltipBorder,
                borderWidth: 1,
                padding: 12,
                cornerRadius: 8,
                displayColors: true,
                titleFont: {
                    size: 12,
                    weight: '600'
                },
                bodyFont: {
                    size: 12
                }
            }
        },
        scales: {
            x: {
                ticks: {
                    color: mutedColor,
                    font: {
                        size: 11
                    }
                },
                grid: {
                    display: false
                },
                border: {
                    display: false
                }
            },
            y: {
                beginAtZero: true,
                ticks: {
                    color: mutedColor,
                    precision: 0,
                    font: {
                        size: 11
                    }
                },
                grid: {
                    color: gridColor
                },
                border: {
                    display: false,
                    dash: [4, 4]
                }
            }
        }
    };
};

// Daily Browsing Activity
export function ActivityLineChart({
    activity = [],
    theme = 'dark',
    period = 'daily'
}) {
    const chartValues = scaleVisitCountsForChart(
        activity.map(item => item.total_visits ?? 0)
    );
    const data = {
        labels: activity.map(item => {
            const bucket = item.bucket || item.activity_date;
            const date = new Date(`${bucket}T00:00:00Z`);

            if (Number.isNaN(date.getTime())) {
                return bucket;
            }

            if (period === 'monthly') {
                return date.toLocaleDateString('en-US', {
                    month: 'short',
                    year: 'numeric',
                    timeZone: 'UTC'
                });
            }

            if (period === 'weekly') {
                return `Wk ${date.toLocaleDateString('en-US', {
                    month: 'short',
                    day: 'numeric',
                    timeZone: 'UTC'
                })}`;
            }

            return date.toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
                timeZone: 'UTC'
            });
        }),
        datasets: [{
            label: 'Individual Website Visits',
            data: chartValues.values,
            borderColor: '#3B82F6',
            backgroundColor: 'rgba(59, 130, 246, 0.15)',
            fill: true,
            tension: 0.4,
            borderWidth: 3,
            pointRadius: 4,
            pointHoverRadius: 7,
            pointBackgroundColor: '#3B82F6',
            pointBorderColor: theme === 'dark' ? '#17243A' : '#FFFFFF',
            pointBorderWidth: 2
        }]
    };

    const options = {
        ...getChartOptions(theme, chartValues.scaleFactor),
        plugins: {
            ...getChartOptions(theme, chartValues.scaleFactor).plugins,
            legend: {
                display: false
            },
            tooltip: {
                ...getChartOptions(theme, chartValues.scaleFactor).plugins.tooltip,
                callbacks: {
                    label: (context) =>
                        `Individual visits: ${formatVisitCount(activity[context.dataIndex].total_visits)} (legacy recorded separately: ${formatVisitCount(activity[context.dataIndex].legacy_recorded_visits || 0)})`
                }
            }
        },
        scales: {
            ...getChartOptions(theme, chartValues.scaleFactor).scales,
            x: {
                ...getChartOptions(theme, chartValues.scaleFactor).scales.x,
                ticks: {
                    ...getChartOptions(theme, chartValues.scaleFactor).scales.x.ticks,
                    maxRotation: 0
                }
            }
        }
    };

    return <Line data={data} options={options} />;
}

// Website Category Distribution
export function CategoryDoughnutChart({
    categories = [],
    theme = 'dark'
}) {
    const isDark = theme === 'dark';
    const chartValues = scaleVisitCountsForChart(
        categories.map(item => item.total_visits)
    );

    const data = {
        labels: categories.map(item => item.category_name),
        datasets: [{
            data: chartValues.values,
            backgroundColor: [
                '#3B82F6',
                '#8B5CF6',
                '#06B6D4',
                '#F59E0B',
                '#10B981',
                '#EF4444',
                '#EC4899'
            ],
            borderColor: isDark ? '#17243A' : '#FFFFFF',
            borderWidth: 3,
            hoverOffset: 8,
            hoverBorderWidth: 3
        }]
    };

    const options = {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '68%',
        animation: {
            animateRotate: true,
            duration: 700
        },
        plugins: {
            title: getChartScaleTitle(theme, chartValues.scaleFactor),
            legend: {
                position: 'bottom',
                labels: {
                    color: isDark ? '#CBD5E1' : '#334155',
                    usePointStyle: true,
                    pointStyle: 'circle',
                    padding: 18,
                    font: {
                        family: 'Inter',
                        size: 12
                    }
                }
            },
            tooltip: {
                backgroundColor: isDark ? '#17243A' : '#FFFFFF',
                titleColor: isDark ? '#CBD5E1' : '#334155',
                bodyColor: isDark ? '#CBD5E1' : '#334155',
                borderColor: isDark ? '#334155' : '#CBD5E1',
                borderWidth: 1,
                padding: 12,
                cornerRadius: 8,
                callbacks: {
                    label: (context) => {
                        return ` ${context.label}: ${formatVisitCount(categories[context.dataIndex].total_visits)} visits`;
                    }
                }
            }
        }
    };

    return <Doughnut data={data} options={options} />;
}

// Most Visited Websites
export function WebsiteBarChart({
    websites = [],
    theme = 'dark'
}) {
    const chartValues = scaleVisitCountsForChart(
        websites.map(item => item.total_visits)
    );
    const data = {
        labels: websites.map(item => {
            try {
                return new URL(item.website_url)
                    .hostname.replace(/^www\./, '');
            } catch {
                return item.website_url;
            }
        }),
        datasets: [{
            label: 'Visits',
            data: chartValues.values,
            backgroundColor: '#3B82F6',
            hoverBackgroundColor: '#60A5FA',
            borderRadius: 6,
            borderSkipped: false,
            barPercentage: 0.7,
            categoryPercentage: 0.8
        }]
    };

    const options = {
        ...getChartOptions(theme, chartValues.scaleFactor),
        plugins: {
            ...getChartOptions(theme, chartValues.scaleFactor).plugins,
            legend: {
                display: false
            },
            tooltip: {
                ...getChartOptions(theme, chartValues.scaleFactor).plugins.tooltip,
                callbacks: {
                    label: (context) => {
                        return ` ${formatVisitCount(websites[context.dataIndex].total_visits)} visits`;
                    }
                }
            }
        },
        scales: {
            ...getChartOptions(theme, chartValues.scaleFactor).scales,
            x: {
                ...getChartOptions(theme, chartValues.scaleFactor).scales.x,
                ticks: {
                    ...getChartOptions(theme, chartValues.scaleFactor).scales.x.ticks,
                    maxRotation: 0,
                    minRotation: 0
                }
            }
        }
    };

    return <Bar data={data} options={options} />;
}

// Hourly Browsing Activity
export function HourlyBarChart({
    hourly = [],
    hourlyWebsites = [],
    theme = 'dark'
}) {
    const byHour = new Map(hourly.map(item => [Number(item.activity_hour), item]));
    const hourly24 = Array.from({ length: 24 }, (_, hour) =>
        byHour.get(hour) || { activity_hour: hour, record_count: 0, total_visits: 0, legacy_recorded_visits: 0 }
    );
    const chartValues = scaleVisitCountsForChart(
        hourly24.map(item => item.total_visits ?? 0)
    );
    const data = {
        labels: hourly24.map(item => {
            const hour = Number(item.activity_hour);

            if (Number.isNaN(hour)) {
                return item.activity_hour;
            }

            return `${hour % 12 || 12} ${hour < 12 ? 'AM' : 'PM'}`;
        }),
        datasets: [{
            label: 'Individual Visits',
            data: chartValues.values,
            backgroundColor: '#2563EB',
            hoverBackgroundColor: '#60A5FA',
            borderRadius: 6,
            borderSkipped: false,
            barPercentage: 0.7,
            categoryPercentage: 0.8
        }]
    };

    const options = {
        ...getChartOptions(theme, chartValues.scaleFactor),
        plugins: {
            ...getChartOptions(theme, chartValues.scaleFactor).plugins,
            legend: {
                display: false
            },
            tooltip: {
                ...getChartOptions(theme, chartValues.scaleFactor).plugins.tooltip,
                callbacks: {
                    title: (context) => {
                        return `Time: ${context[0].label}`;
                    },
                    label: (context) => {
                        return `Individual visits: ${formatVisitCount(hourly24[context.dataIndex].total_visits || 0)} (legacy excluded: ${formatVisitCount(hourly24[context.dataIndex].legacy_recorded_visits || 0)})`;
                    },
                    afterBody: (context) => {
                        const selectedHour = Number(
                            hourly24[context[0].dataIndex]?.activity_hour
                        );

                        const websitesAtHour = hourlyWebsites.filter(
                            item => Number(item.activity_hour) === selectedHour
                        );

                        if (websitesAtHour.length === 0) {
                            return ['No website details available.'];
                        }

                        return [
                            '',
                            'Websites (individual visits this hour):',
                            ...websitesAtHour.map(item => {
                                let websiteName = item.website_url;

                                try {
                                    websiteName = new URL(
                                        item.website_url
                                    ).hostname.replace(/^www\./, '');
                                } catch {
                                    // Keep original URL if invalid.
                                }

                                return `${websiteName}: ${formatVisitCount(item.total_visits || 0)} individual visits`;
                            })
                        ];
                    }
                }
            }
        },
        scales: {
            ...getChartOptions(theme, chartValues.scaleFactor).scales,
            x: {
                ...getChartOptions(theme, chartValues.scaleFactor).scales.x,
                ticks: {
                    ...getChartOptions(theme, chartValues.scaleFactor).scales.x.ticks,
                    maxRotation: 0,
                    autoSkip: true,
                    maxTicksLimit: 12
                }
            }
        }
    };

    return <Bar data={data} options={options} />;
}
