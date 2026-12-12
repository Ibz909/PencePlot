/**
 * The finance engine: every figure PencePlot shows is calculated here, in
 * whole pence, by pure functions with no React or browser code. Pages, and
 * later the AI tools, read figures from these functions rather than working
 * them out themselves.
 */
export * from './allowance';
export * from './budgets';
export * from './forecast';
export * from './goals';
export * from './insights';
export * from './insightExplanation';
export * from './recurringPayments';
export * from './regularPayments';
export * from './schedule';
export * from './spending';
export * from './totals';
export * from './trends';
