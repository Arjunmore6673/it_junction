import { useState, useEffect, useRef } from 'react';
import { FirestoreService } from '../../firebase/firestoreService';
import type { RepairJob, Customer } from '../../types';
import {
    Wrench, CheckCircle, PackageSearch, AlertCircle,
    Clock, ArrowRight, X, Calendar, ChevronDown,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';

// ── Types ────────────────────────────────────────────────────────────────────

type Status = RepairJob['status'];

type DatePreset = 'today' | 'yesterday' | 'last7' | 'last30' | 'custom' | 'all';

interface DateRange {
    from: Date | null;
    to: Date | null;
}

// ── Constants ────────────────────────────────────────────────────────────────

const ALL_STATUSES: Status[] = [
    'Pending Diagnosis',
    'In Repair',
    'Parts Ordered',
    'Ready for Pickup',
    'Delivered',
];

const STATUS_META: Record<string, { color: string; bg: string; pill: string; icon: typeof AlertCircle }> = {
    'Pending Diagnosis': { color: 'text-yellow-700', bg: 'bg-yellow-50',  pill: 'bg-yellow-100 text-yellow-800 border-yellow-300 hover:bg-yellow-200', icon: AlertCircle   },
    'In Repair':         { color: 'text-orange-700', bg: 'bg-orange-50',  pill: 'bg-orange-100 text-orange-800 border-orange-300 hover:bg-orange-200', icon: Wrench         },
    'Parts Ordered':     { color: 'text-blue-700',   bg: 'bg-blue-50',    pill: 'bg-blue-100 text-blue-800 border-blue-300 hover:bg-blue-200',         icon: PackageSearch  },
    'Ready for Pickup':  { color: 'text-purple-700', bg: 'bg-purple-50',  pill: 'bg-purple-100 text-purple-800 border-purple-300 hover:bg-purple-200', icon: PackageSearch  },
    'Delivered':         { color: 'text-gray-600',   bg: 'bg-gray-50',    pill: 'bg-gray-100 text-gray-700 border-gray-300 hover:bg-gray-200',         icon: CheckCircle    },
};

const STATUS_BADGE: Record<string, string> = {
    'Pending Diagnosis': 'bg-yellow-100 text-yellow-800',
    'Parts Ordered':     'bg-blue-100 text-blue-800',
    'In Repair':         'bg-orange-100 text-orange-800',
    'Ready for Pickup':  'bg-purple-100 text-purple-800',
    'Completed':         'bg-green-100 text-green-800',
    'Delivered':         'bg-gray-100 text-gray-700',
};

const DEFAULT_STATUS_FILTERS: Status[] = ['Pending Diagnosis', 'Ready for Pickup'];

// ── Date helpers ─────────────────────────────────────────────────────────────

function startOfDay(d: Date) {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    return x;
}
function endOfDay(d: Date) {
    const x = new Date(d);
    x.setHours(23, 59, 59, 999);
    return x;
}
function daysAgo(n: number) {
    const d = new Date();
    d.setDate(d.getDate() - n);
    return d;
}
function toInputDate(d: Date) {
    return d.toISOString().slice(0, 10); // "YYYY-MM-DD"
}

function presetRange(preset: DatePreset): DateRange {
    const now = new Date();
    switch (preset) {
        case 'today':     return { from: startOfDay(now),         to: endOfDay(now)          };
        case 'yesterday': return { from: startOfDay(daysAgo(1)),  to: endOfDay(daysAgo(1))   };
        case 'last7':     return { from: startOfDay(daysAgo(6)),  to: endOfDay(now)           };
        case 'last30':    return { from: startOfDay(daysAgo(29)), to: endOfDay(now)           };
        default:          return { from: null, to: null };
    }
}

function presetLabel(preset: DatePreset, custom: DateRange): string {
    switch (preset) {
        case 'today':     return 'Today';
        case 'yesterday': return 'Yesterday';
        case 'last7':     return 'Last 7 days';
        case 'last30':    return 'Last 30 days';
        case 'all':       return 'All time';
        case 'custom': {
            const f = custom.from ? custom.from.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '?';
            const t = custom.to   ? custom.to.toLocaleDateString('en-IN',   { day: 'numeric', month: 'short' }) : '?';
            return `${f} – ${t}`;
        }
    }
}

const DATE_PRESETS: { key: DatePreset; label: string }[] = [
    { key: 'today',     label: 'Today'       },
    { key: 'yesterday', label: 'Yesterday'   },
    { key: 'last7',     label: 'Last 7 days' },
    { key: 'last30',    label: 'Last 30 days'},
    { key: 'all',       label: 'All time'    },
    { key: 'custom',    label: 'Custom range'},
];

// ── Component ────────────────────────────────────────────────────────────────

export default function Dashboard() {
    const [jobs, setJobs]               = useState<RepairJob[]>([]);
    const [customersMap, setCustomersMap] = useState<Record<string, Customer>>({});
    const [loading, setLoading]         = useState(true);

    // Status filters
    const [activeFilters, setActiveFilters] = useState<Set<Status>>(new Set(DEFAULT_STATUS_FILTERS));

    // Date filters
    const [datePreset, setDatePreset]   = useState<DatePreset>('all');
    const [dateRange, setDateRange]     = useState<DateRange>({ from: null, to: null });
    const [customFrom, setCustomFrom]   = useState('');
    const [customTo, setCustomTo]       = useState('');
    const [showDateMenu, setShowDateMenu] = useState(false);
    const dateMenuRef = useRef<HTMLDivElement>(null);

    const navigate = useNavigate();

    // Close dropdown on outside click
    useEffect(() => {
        const handler = (e: MouseEvent) => {
            if (dateMenuRef.current && !dateMenuRef.current.contains(e.target as Node)) {
                setShowDateMenu(false);
            }
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, []);

    useEffect(() => {
        (async () => {
            try {
                const [jobsData, customersData] = await Promise.all([
                    FirestoreService.getRepairJobs(),
                    FirestoreService.getCustomers(),
                ]);
                setJobs(jobsData);
                const cMap: Record<string, Customer> = {};
                for (const c of customersData) cMap[c.id] = c;
                setCustomersMap(cMap);
            } catch (err) {
                console.error('Failed to fetch dashboard data', err);
            } finally {
                setLoading(false);
            }
        })();
    }, []);

    // ── Handlers ──────────────────────────────────────────────────────────────

    const toggleFilter = (status: Status) => {
        setActiveFilters(prev => {
            const next = new Set(prev);
            if (next.has(status)) { if (next.size > 1) next.delete(status); }
            else next.add(status);
            return next;
        });
    };

    const selectAll   = () => setActiveFilters(new Set(ALL_STATUSES));
    const isAllSelected = activeFilters.size === ALL_STATUSES.length;

    const applyPreset = (preset: DatePreset) => {
        if (preset === 'custom') {
            setDatePreset('custom');
            // keep dropdown open for custom input
            return;
        }
        setDatePreset(preset);
        setDateRange(presetRange(preset));
        setShowDateMenu(false);
    };

    const applyCustomRange = () => {
        if (!customFrom || !customTo) return;
        setDateRange({
            from: startOfDay(new Date(customFrom)),
            to:   endOfDay(new Date(customTo)),
        });
        setShowDateMenu(false);
    };

    const clearDate = () => {
        setDatePreset('all');
        setDateRange({ from: null, to: null });
        setCustomFrom('');
        setCustomTo('');
    };

    // ── Derived data ──────────────────────────────────────────────────────────

    const dateFiltered = jobs.filter(job => {
        if (!dateRange.from && !dateRange.to) return true;
        const t = new Date(job.createdAt).getTime();
        const from = dateRange.from?.getTime() ?? -Infinity;
        const to   = dateRange.to?.getTime()   ??  Infinity;
        return t >= from && t <= to;
    });

    const filteredJobs = dateFiltered.filter(j => activeFilters.has(j.status as Status));

    const statCards = [
        { name: 'Pending Diagnosis' as Status, icon: AlertCircle  },
        { name: 'In Repair'         as Status, icon: Wrench        },
        { name: 'Ready for Pickup'  as Status, icon: PackageSearch },
        { name: 'Delivered'         as Status, icon: CheckCircle   },
    ];

    const isDateActive = datePreset !== 'all';

    // ── Render ────────────────────────────────────────────────────────────────

    if (loading) {
        return <div className="h-64 flex items-center justify-center text-gray-400">Loading dashboard data…</div>;
    }

    return (
        <div>
            {/* Header */}
            <div className="mb-8 flex justify-between items-center">
                <div>
                    <h1 className="text-2xl font-bold text-gray-900">Dashboard</h1>
                    <p className="mt-1 text-sm text-gray-500">Overview of current repair jobs and shop status.</p>
                </div>
                <Link
                    to="/admin/new-job"
                    className="inline-flex items-center justify-center px-4 py-2 border border-transparent text-sm font-medium rounded-md shadow-sm text-white bg-brand-600 hover:bg-brand-700"
                >
                    New Repair Job
                </Link>
            </div>

            {/* Stat Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
                {statCards.map(({ name, icon: Icon }) => {
                    const meta    = STATUS_META[name];
                    const count   = dateFiltered.filter(j => j.status === name).length;
                    const isActive = activeFilters.has(name);
                    return (
                        <button
                            key={name}
                            type="button"
                            onClick={() => toggleFilter(name)}
                            className={`
                                text-left rounded-lg shadow-sm p-6 border flex items-center transition-all duration-150
                                ${isActive
                                    ? `${meta.bg} border-current ${meta.color} ring-2 ring-offset-1 ring-current`
                                    : 'bg-white border-gray-100 text-gray-400 hover:border-gray-300'}
                            `}
                        >
                            <div className={`p-3 rounded-xl mr-4 ${isActive ? 'bg-white/60' : 'bg-gray-100'}`}>
                                <Icon className={`h-6 w-6 ${isActive ? meta.color : 'text-gray-400'}`} />
                            </div>
                            <div>
                                <p className={`text-sm font-medium ${isActive ? 'text-current' : 'text-gray-500'}`}>{name}</p>
                                <p className={`text-2xl font-bold ${isActive ? meta.color : 'text-gray-700'}`}>{count}</p>
                            </div>
                        </button>
                    );
                })}
            </div>

            {/* Jobs panel */}
            <div className="bg-white shadow-sm rounded-lg border border-gray-200">

                {/* ── Filter bar ─────────────────────────────────────────── */}
                <div className="px-4 pt-4 pb-3 border-b border-gray-200 sm:px-6 space-y-3">

                    {/* Row 1: Status pills + job count + view-all */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-medium text-gray-500 mr-1">Status:</span>

                            <button
                                type="button"
                                onClick={selectAll}
                                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border transition-all
                                    ${isAllSelected ? 'bg-gray-800 text-white border-gray-800' : 'bg-white text-gray-500 border-gray-300 hover:bg-gray-50'}`}
                            >
                                All
                            </button>

                            {ALL_STATUSES.map(status => {
                                const meta     = STATUS_META[status];
                                const isActive = activeFilters.has(status);
                                return (
                                    <button
                                        key={status}
                                        type="button"
                                        onClick={() => toggleFilter(status)}
                                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border transition-all
                                            ${isActive ? `${meta.pill} border-current` : 'bg-white text-gray-400 border-gray-200 hover:bg-gray-50'}`}
                                    >
                                        {isActive && <X className="h-3 w-3" />}
                                        {status}
                                    </button>
                                );
                            })}
                        </div>

                        <div className="flex items-center gap-3">
                            <span className="text-xs text-gray-400">
                                {filteredJobs.length} job{filteredJobs.length !== 1 ? 's' : ''}
                            </span>
                            <Link
                                to="/admin/customers"
                                className="text-sm text-brand-600 hover:text-brand-800 font-medium flex items-center gap-1"
                            >
                                View all <ArrowRight className="h-3.5 w-3.5" />
                            </Link>
                        </div>
                    </div>

                    {/* Row 2: Date filter */}
                    <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-medium text-gray-500 mr-1">Date:</span>

                        {/* Dropdown trigger */}
                        <div className="relative" ref={dateMenuRef}>
                            <button
                                type="button"
                                onClick={() => setShowDateMenu(v => !v)}
                                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all
                                    ${isDateActive
                                        ? 'bg-brand-600 text-white border-brand-600 hover:bg-brand-700'
                                        : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-50'}`}
                            >
                                <Calendar className="h-3.5 w-3.5" />
                                {presetLabel(datePreset, dateRange)}
                                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showDateMenu ? 'rotate-180' : ''}`} />
                            </button>

                            {/* Dropdown menu */}
                            {showDateMenu && (
                                <div className="absolute left-0 mt-2 z-20 bg-white border border-gray-200 rounded-xl shadow-lg w-64 overflow-hidden">
                                    <div className="py-1">
                                        {DATE_PRESETS.map(({ key, label }) => (
                                            <button
                                                key={key}
                                                type="button"
                                                onClick={() => applyPreset(key)}
                                                className={`w-full text-left px-4 py-2.5 text-sm flex items-center justify-between hover:bg-gray-50 transition-colors
                                                    ${datePreset === key ? 'text-brand-600 font-semibold bg-brand-50' : 'text-gray-700'}`}
                                            >
                                                {label}
                                                {datePreset === key && <span className="h-2 w-2 rounded-full bg-brand-600 inline-block" />}
                                            </button>
                                        ))}
                                    </div>

                                    {/* Custom range inputs */}
                                    {datePreset === 'custom' && (
                                        <div className="border-t border-gray-100 p-3 space-y-2">
                                            <div className="grid grid-cols-2 gap-2">
                                                <div>
                                                    <label className="block text-xs text-gray-500 mb-1">From</label>
                                                    <input
                                                        type="date"
                                                        value={customFrom}
                                                        max={customTo || toInputDate(new Date())}
                                                        onChange={e => setCustomFrom(e.target.value)}
                                                        className="w-full text-xs border border-gray-300 rounded-md p-1.5 focus:ring-brand-500 focus:border-brand-500"
                                                    />
                                                </div>
                                                <div>
                                                    <label className="block text-xs text-gray-500 mb-1">To</label>
                                                    <input
                                                        type="date"
                                                        value={customTo}
                                                        min={customFrom}
                                                        max={toInputDate(new Date())}
                                                        onChange={e => setCustomTo(e.target.value)}
                                                        className="w-full text-xs border border-gray-300 rounded-md p-1.5 focus:ring-brand-500 focus:border-brand-500"
                                                    />
                                                </div>
                                            </div>
                                            <button
                                                type="button"
                                                disabled={!customFrom || !customTo}
                                                onClick={applyCustomRange}
                                                className="w-full py-1.5 text-xs font-semibold bg-brand-600 text-white rounded-md hover:bg-brand-700 disabled:opacity-40 transition-colors"
                                            >
                                                Apply range
                                            </button>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>

                        {/* Clear date badge */}
                        {isDateActive && (
                            <button
                                type="button"
                                onClick={clearDate}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs text-gray-500 border border-gray-200 hover:bg-gray-100 transition-all"
                            >
                                <X className="h-3 w-3" /> Clear
                            </button>
                        )}
                    </div>
                </div>

                {/* ── Job Rows ────────────────────────────────────────────── */}
                <ul className="divide-y divide-gray-200">
                    {filteredJobs.slice(0, 20).map((job) => {
                        const customer = customersMap[job.customerId];
                        return (
                            <li key={job.id}>
                                <button
                                    type="button"
                                    className="w-full text-left px-4 py-4 sm:px-6 hover:bg-gray-50 transition-colors"
                                    onClick={() => navigate(`/admin/customers?job=${job.id}`)}
                                >
                                    <div className="flex items-center justify-between">
                                        <div className="truncate flex-1 min-w-0">
                                            <div className="flex items-center gap-2">
                                                <p className="text-sm font-semibold text-brand-600 truncate">{job.id}</p>
                                                <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold flex-shrink-0 ${STATUS_BADGE[job.status] ?? 'bg-gray-100 text-gray-700'}`}>
                                                    {job.status}
                                                </span>
                                            </div>
                                            <p className="mt-0.5 text-sm text-gray-700 font-medium">
                                                {customer ? customer.name : 'Unknown'}
                                                {customer && <span className="text-gray-400 font-normal ml-1">· {customer.mobile}</span>}
                                            </p>
                                            <p className="text-xs text-gray-500 truncate mt-0.5">
                                                {job.deviceBrand} {job.deviceModel} — {job.reportedProblem}
                                            </p>
                                        </div>
                                        <div className="ml-4 flex items-center gap-2 flex-shrink-0 text-xs text-gray-400">
                                            <Clock className="h-3 w-3" />
                                            {new Date(job.createdAt).toLocaleDateString('en-IN')}
                                            <ArrowRight className="h-3.5 w-3.5 text-gray-300" />
                                        </div>
                                    </div>
                                </button>
                            </li>
                        );
                    })}

                    {filteredJobs.length === 0 && (
                        <li className="px-4 py-10 text-center">
                            <div className="flex flex-col items-center gap-2 text-gray-400">
                                <PackageSearch className="h-8 w-8" />
                                <p className="text-sm font-medium">No jobs match the selected filters.</p>
                                <div className="flex gap-3 mt-1">
                                    <button type="button" onClick={selectAll} className="text-xs text-brand-600 hover:underline">
                                        Clear status filter
                                    </button>
                                    {isDateActive && (
                                        <button type="button" onClick={clearDate} className="text-xs text-brand-600 hover:underline">
                                            Clear date filter
                                        </button>
                                    )}
                                </div>
                            </div>
                        </li>
                    )}
                </ul>
            </div>
        </div>
    );
}
