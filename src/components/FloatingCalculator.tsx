import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Calculator, Delete, GripHorizontal, Minus, X } from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { evaluateCalculatorExpression } from '../lib/financeMath';

const CALC_STATE_KEY = 'peso_ledger_calc_state_v1';

interface CalcPersistedState {
  expression: string;
  position: { x: number; y: number } | null;
}

function readCalcState(): CalcPersistedState {
  try {
    const raw = localStorage.getItem(CALC_STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CalcPersistedState>;
      return {
        expression: typeof parsed.expression === 'string' ? parsed.expression : '',
        position:
          parsed.position && typeof parsed.position.x === 'number' && typeof parsed.position.y === 'number'
            ? parsed.position
            : null,
      };
    }
  } catch {
    // ignore
  }
  return { expression: '', position: null };
}

function clampPosition(pos: { x: number; y: number }, w: number, h: number) {
  if (typeof window === 'undefined') return pos;
  return {
    x: Math.max(8, Math.min(pos.x, window.innerWidth - w - 8)),
    y: Math.max(8, Math.min(pos.y, window.innerHeight - h - 8)),
  };
}

function formatDisplayNumber(val: string): string {
  if (!val || val === '-') return val || '0';
  const neg = val.startsWith('-');
  const abs = neg ? val.slice(1) : val;
  const [intPart = '0', decPart] = abs.split('.');
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const sign = neg ? '-' : '';
  return decPart !== undefined ? `${sign}${formattedInt}.${decPart}` : `${sign}${formattedInt}`;
}

export function FloatingCalculator() {
  const { calcMode, setCalcMode, applyCalculatorResultToTarget } = useFinance();
  const [state, setState] = useState<CalcPersistedState>(() => readCalcState());
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ offsetX: number; offsetY: number } | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(CALC_STATE_KEY, JSON.stringify(state));
    } catch {
      // ignore
    }
  }, [state]);

  const evalRes = evaluateCalculatorExpression(state.expression);
  const previewValue = evalRes.ok ? evalRes.value : null;

  const appendChar = useCallback((ch: string) => {
    setErrorMsg(null);
    setFeedback(null);
    setState((prev) => ({ ...prev, expression: prev.expression + ch }));
  }, []);

  const appendOp = useCallback((op: '+' | '-' | '*' | '/') => {
    setErrorMsg(null);
    setFeedback(null);
    setState((prev) => {
      const expr = prev.expression.trim();
      if (!expr && op === '-') return { ...prev, expression: '-' };
      if (!expr) return prev;
      if (/[+\-*/]$/.test(expr)) {
        return { ...prev, expression: expr.slice(0, -1) + op };
      }
      return { ...prev, expression: expr + op };
    });
  }, []);

  const appendDot = useCallback(() => {
    setErrorMsg(null);
    setFeedback(null);
    setState((prev) => {
      const parts = prev.expression.split(/[+\-*/]/);
      const last = parts[parts.length - 1] ?? '';
      if (last.includes('.')) return prev;
      return { ...prev, expression: prev.expression + (last === '' ? '0.' : '.') };
    });
  }, []);

  const handlePercent = useCallback(() => {
    setErrorMsg(null);
    setState((prev) => {
      if (!prev.expression || /[+\-*/%]$/.test(prev.expression)) return prev;
      return { ...prev, expression: `${prev.expression}%` };
    });
  }, []);

  const handleToggleSign = useCallback(() => {
    setErrorMsg(null);
    setState((prev) => {
      if (!prev.expression) return { ...prev, expression: '-' };
      if (prev.expression.startsWith('-')) return { ...prev, expression: prev.expression.slice(1) };
      return { ...prev, expression: `-${prev.expression}` };
    });
  }, []);

  const handleClear = useCallback(() => {
    setErrorMsg(null);
    setFeedback(null);
    setState((prev) => ({ ...prev, expression: '' }));
  }, []);

  const handleBackspace = useCallback(() => {
    setErrorMsg(null);
    setState((prev) => ({ ...prev, expression: prev.expression.slice(0, -1) }));
  }, []);

  const handleEquals = useCallback(() => {
    const res = evaluateCalculatorExpression(state.expression);
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    setErrorMsg(null);
    setState((prev) => ({ ...prev, expression: res.value }));
  }, [state.expression]);

  const handleUseResult = useCallback(() => {
    const res = evaluateCalculatorExpression(state.expression);
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    const num = Number(res.value);
    if (!Number.isFinite(num) || num <= 0) {
      setErrorMsg('Result must be greater than zero to insert.');
      return;
    }
    const applied = applyCalculatorResultToTarget(num.toFixed(2));
    if (!applied.ok) {
      setFeedback(applied.message ?? 'Open a form to insert.');
    } else {
      setFeedback(`Inserted into ${applied.targetLabel}`);
    }
  }, [state.expression, applyCalculatorResultToTarget]);

  const startDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-no-drag="true"]')) return;
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragRef.current = { offsetX: e.clientX - rect.left, offsetY: e.clientY - rect.top };

    const onMove = (ev: PointerEvent) => {
      if (!dragRef.current) return;
      const clamped = clampPosition(
        { x: ev.clientX - dragRef.current.offsetX, y: ev.clientY - dragRef.current.offsetY },
        320,
        450
      );
      setState((prev) => ({ ...prev, position: clamped }));
    };
    const onUp = () => {
      dragRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  if (calcMode === 'hidden') return null;

  if (calcMode === 'minimized') {
    return (
      <div className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] lg:bottom-5 right-4 lg:right-5 z-30">
        <button
          type="button"
          onClick={() => setCalcMode('expanded')}
          aria-label="Open calculator"
          title="Open calculator"
          className="w-12 h-12 rounded-full bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white shadow-lg border border-teal-600/20 flex items-center justify-center cursor-pointer active:scale-95 transition-all duration-150"
        >
          <Calculator className="w-5 h-5" />
        </button>
      </div>
    );
  }

  const clampedPos = state.position ? clampPosition(state.position, 320, 450) : null;
  const stylePos = clampedPos
    ? { left: `${clampedPos.x}px`, top: `${clampedPos.y}px` }
    : undefined;

  const displayMain = errorMsg || (previewValue === null ? '0' : formatDisplayNumber(previewValue));
  const exprFormatted = state.expression
    ? state.expression.replace(/\*/g, '×').replace(/\//g, '÷')
    : '0';

  return (
    <div
      ref={rootRef}
      data-calc-root
      data-testid="floating-calculator"
      style={stylePos}
      role="region"
      aria-label="Floating calculator"
      tabIndex={-1}
      className={`fixed z-40 w-80 max-w-[calc(100vw-1rem)] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl overflow-hidden ${
        clampedPos ? '' : 'right-3 sm:right-5 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] lg:bottom-5'
      }`}
    >
      <div
        onPointerDown={startDrag}
        className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 cursor-move select-none touch-none"
      >
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
          <GripHorizontal className="w-4 h-4 text-slate-400" />
          <span>Calculator</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            data-no-drag="true"
            onClick={() => setCalcMode('minimized')}
            aria-label="Minimize calculator"
            title="Minimize calculator"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-700"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            data-no-drag="true"
            onClick={() => setCalcMode('hidden')}
            aria-label="Close calculator"
            title="Hide calculator"
            className="p-1.5 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 dark:text-slate-400 dark:hover:text-red-400 dark:hover:bg-red-950/50"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="px-4 pt-3 pb-3 bg-white dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800 text-right">
        <div data-testid="calc-expression" className="text-xs font-mono-num text-slate-500 dark:text-slate-400 truncate min-h-4">
          {exprFormatted}
        </div>
        <div
          data-testid="calc-display"
          className={`mt-1 font-mono-num font-bold tracking-tight truncate ${
            errorMsg ? 'text-base text-red-600 dark:text-red-400' : 'text-2xl text-slate-900 dark:text-white'
          }`}
        >
          {displayMain}
        </div>
        {feedback && (
          <p className="mt-1 text-[11px] text-teal-700 dark:text-teal-400 text-left truncate">{feedback}</p>
        )}
      </div>

      <div className="p-3 space-y-2 bg-white dark:bg-slate-900">
        <div className="grid grid-cols-4 gap-1.5">
          <button
            type="button"
            onClick={handleClear}
            className="h-10 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold text-rose-600 dark:text-rose-400"
          >
            AC
          </button>
          <button
            type="button"
            onClick={handleToggleSign}
            aria-label="Toggle positive or negative"
            className="h-10 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
          >
            +/-
          </button>
          <button
            type="button"
            onClick={handlePercent}
            aria-label="Percent"
            className="h-10 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-200"
          >
            %
          </button>
          <button
            type="button"
            onClick={() => appendOp('/')}
            aria-label="Divide"
            className="h-10 rounded-lg bg-teal-50 hover:bg-teal-100 dark:bg-teal-950/60 dark:hover:bg-teal-900/70 text-base font-semibold text-teal-800 dark:text-teal-300"
          >
            ÷
          </button>

          {['7', '8', '9'].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => appendChar(d)}
              className="h-10 rounded-lg bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/50 dark:hover:bg-slate-800 text-sm font-mono-num font-semibold text-slate-900 dark:text-white"
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            onClick={() => appendOp('*')}
            aria-label="Multiply"
            className="h-10 rounded-lg bg-teal-50 hover:bg-teal-100 dark:bg-teal-950/60 dark:hover:bg-teal-900/70 text-base font-semibold text-teal-800 dark:text-teal-300"
          >
            ×
          </button>

          {['4', '5', '6'].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => appendChar(d)}
              className="h-10 rounded-lg bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/50 dark:hover:bg-slate-800 text-sm font-mono-num font-semibold text-slate-900 dark:text-white"
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            onClick={() => appendOp('-')}
            aria-label="Subtract"
            className="h-10 rounded-lg bg-teal-50 hover:bg-teal-100 dark:bg-teal-950/60 dark:hover:bg-teal-900/70 text-base font-semibold text-teal-800 dark:text-teal-300"
          >
            -
          </button>

          {['1', '2', '3'].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => appendChar(d)}
              className="h-10 rounded-lg bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/50 dark:hover:bg-slate-800 text-sm font-mono-num font-semibold text-slate-900 dark:text-white"
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            onClick={() => appendOp('+')}
            aria-label="Add"
            className="h-10 rounded-lg bg-teal-50 hover:bg-teal-100 dark:bg-teal-950/60 dark:hover:bg-teal-900/70 text-base font-semibold text-teal-800 dark:text-teal-300"
          >
            +
          </button>

          <button
            type="button"
            onClick={() => appendChar('0')}
            className="h-10 rounded-lg bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/50 dark:hover:bg-slate-800 text-sm font-mono-num font-semibold text-slate-900 dark:text-white"
          >
            0
          </button>
          <button
            type="button"
            onClick={appendDot}
            className="h-10 rounded-lg bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/50 dark:hover:bg-slate-800 text-sm font-mono-num font-semibold text-slate-900 dark:text-white"
          >
            .
          </button>
          <button
            type="button"
            onClick={handleBackspace}
            aria-label="Delete last digit"
            className="h-10 rounded-lg bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/50 dark:hover:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-200"
          >
            <Delete className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleEquals}
            aria-label="Equals"
            className="h-10 rounded-lg bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-base font-semibold text-white"
          >
            =
          </button>
        </div>

        <button
          type="button"
          onClick={handleUseResult}
          className="w-full py-2 rounded-lg border border-teal-700/30 dark:border-teal-500/40 bg-teal-50/70 hover:bg-teal-100/80 dark:bg-teal-950/40 dark:hover:bg-teal-900/50 text-xs font-semibold text-teal-800 dark:text-teal-300 transition-colors"
        >
          Use Result
        </button>
      </div>
    </div>
  );
}
