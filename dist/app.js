const providers = ["remitly", "taptap"];
const providerNames = { remitly: "Remitly", taptap: "Taptap Send" };
const dateFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric",
  hour: "numeric", minute: "2-digit", timeZoneName: "short",
});
const dayFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC", month: "short", day: "numeric",
});
const historyDateFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC", month: "short", day: "numeric", year: "numeric",
});
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const taka = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rateFormat = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const comparisonMin = 20;
const comparisonMax = 1000;
const comparisonMargins = { left: 55, right: 10, top: 40, bottom: 23 };
const historyMargins = { left: 54, right: 10, top: 14, bottom: 27 };

const sendAmount = document.querySelector("#send-amount");
const budgetMode = document.querySelector("#budget-mode");
const amountLabel = document.querySelector("#amount-label");
const feeNote = document.querySelector("#fee-note");
const method = document.querySelector("#method");
const wallet = document.querySelector("#wallet");
const walletField = document.querySelector("#wallet-field");
const remitlyFeeLabel = document.querySelector("#remitly-fee-label");
const incentive = document.querySelector("#incentive");
const refresh = document.querySelector("#refresh");
const status = document.querySelector("#status");
const transferSummary = document.querySelector("#transfer-summary");
const deliveryOptions = document.querySelector("#delivery-options");
const chart = document.querySelector("#chart");
const empty = document.querySelector("#empty");
const history = document.querySelector("#rate-history");
const historyTooltip = document.querySelector("#history-tooltip");
const historyTooltipDate = document.querySelector("#history-tooltip-date");
const historyTooltipValues = historyTooltip.querySelectorAll("[data-history-provider]");
const historyAnnouncement = document.querySelector("#history-chart-announcement");
const comparisonBand = document.querySelector("#comparison-band");
const comparisonThreshold = document.querySelector("#comparison-threshold");
const comparisonResult = document.querySelector("#comparison-result");
const comparisonReference = document.querySelector("#comparison-reference");
const comparisonFigure = document.querySelector("#comparison-figure");
const comparisonChart = document.querySelector("#comparison-chart");
const comparisonXAxis = document.querySelector(".comparison-x-title");
const comparisonRangeNote = document.querySelector("#comparison-range-note");
const comparisonTooltip = document.querySelector("#comparison-tooltip");
const comparisonTooltipAmount = document.querySelector("#comparison-tooltip-amount");
const comparisonAnnouncement = document.querySelector("#comparison-chart-announcement");
const tooltipValues = comparisonTooltip.querySelectorAll("[data-tooltip-provider]");
const cards = Object.fromEntries(providers.map((name) => [
  name, document.querySelector(`[data-provider="${name}"]`),
]));

let snapshot = { days: {}, checks: {} };
let loading = false;
let dataUnavailable = false;
let refreshFailed = false;
let comparisonPlot = null;
let comparisonCursor = null;
let historyCursor = null;
let historyHoverRows = [];

function estimate(amount, fee, rate, useIncentive, isBudget) {
  const amountCents = Math.round(amount * 100);
  const feeCents = Math.round(fee * 100);
  const sentCents = isBudget ? amountCents - feeCents : amountCents;
  if (sentCents <= 0) return null;
  const converted = Math.round(sentCents * rate);
  const bonus = useIncentive ? Math.round(converted * 0.025) : 0;
  return {
    cost: (sentCents + feeCents) / 100,
    sent: sentCents / 100,
    converted: converted / 100,
    bonus: bonus / 100,
    total: (converted + bonus) / 100,
  };
}

function walletQuote(record, option) {
  const legacy = record?.methods.mobile;
  return record?.methods[option.value] ?? (legacy?.option === option.dataset.label ? legacy : undefined);
}

function selectedQuote(record, provider, delivery = method.value, option = wallet.selectedOptions[0]) {
  if (provider === "taptap" && delivery === "mobile") {
    return walletQuote(record, option);
  }
  return record?.methods[delivery];
}

function latestQuote(dates, provider, delivery, option) {
  for (const date of dates) {
    const record = snapshot.days[date][provider];
    const quote = selectedQuote(record, provider, delivery, option);
    if (quote) return { record, quote };
  }
  return {};
}

function lastChecked(record) {
  const time = document.createElement("time");
  time.dateTime = record.recordedAt;
  time.textContent = `Last checked successfully ${dateFormat.format(new Date(record.recordedAt))}`;
  return time;
}

function renderTransferSummary([remitly, taptap]) {
  transferSummary.hidden = !(remitly && taptap);
  if (!remitly || !taptap) {
    transferSummary.textContent = "";
    return;
  }

  const payoutDifference = Math.round((remitly.total - taptap.total) * 100) / 100;
  const costDifference = Math.round((remitly.cost - taptap.cost) * 100) / 100;
  if (!payoutDifference) {
    const cost = costDifference
      ? `${providerNames[costDifference < 0 ? "remitly" : "taptap"]} costs ${usd.format(Math.abs(costDifference))} less.`
      : `You pay ${usd.format(remitly.cost)} either way.`;
    transferSummary.textContent = `Both deliver ${taka.format(remitly.total)} BDT. ${cost}`;
    return;
  }

  const winner = payoutDifference > 0 ? "remitly" : "taptap";
  const winnerCost = winner === "remitly" ? costDifference : -costDifference;
  const payout = `${providerNames[winner]} delivers ${taka.format(Math.abs(payoutDifference))} BDT more`;
  transferSummary.textContent = winnerCost
    ? `${payout} and costs ${usd.format(Math.abs(winnerCost))} ${winnerCost > 0 ? "more" : "less"}.`
    : `${payout} for the same ${usd.format(remitly.cost)} total cost.`;
}

function deliveryCell(dates, provider, delivery, option, amount, isBudget) {
  const cell = document.createElement("td");
  const { record, quote } = latestQuote(dates, provider, delivery, option);
  if (!quote) {
    cell.textContent = "Quote unavailable";
    return cell;
  }

  const transfer = amount === null ? null : estimate(amount, quote.fee, quote.rate, incentive.checked, isBudget);
  const payout = document.createElement("strong");
  payout.textContent = transfer ? `${taka.format(transfer.total)} BDT` : "—";
  const costs = document.createElement("span");
  const fee = `${usd.format(quote.fee)} fee`;
  costs.textContent = transfer ? `${usd.format(transfer.cost)} total · ${fee}` : fee;
  cell.append(payout, costs, lastChecked(record));
  if (!quote.flatFee) {
    const reference = document.createElement("span");
    reference.textContent = "Fee at $100 sent";
    cell.append(reference);
  }
  return cell;
}

function renderDeliveryOptions(dates, amount, isBudget) {
  const rows = [
    { delivery: "bank", label: "Bank deposit" },
    ...Array.from(wallet.options, (option) => ({ delivery: "mobile", label: option.dataset.label, option })),
    { delivery: "cash", label: "Cash pickup" },
  ];
  const fragment = document.createDocumentFragment();
  for (const { delivery, label, option } of rows) {
    const row = document.createElement("tr");
    const heading = document.createElement("th");
    heading.scope = "row";
    heading.textContent = label;
    row.append(heading);
    if (delivery !== "mobile" || option === wallet.options[0]) {
      const remitly = deliveryCell(dates, "remitly", delivery, option, amount, isBudget);
      if (delivery === "mobile") {
        remitly.rowSpan = wallet.options.length;
        const label = document.createElement("span");
        label.textContent = "General mobile wallet quote";
        remitly.prepend(label);
      }
      row.append(remitly);
    }
    row.append(deliveryCell(dates, "taptap", delivery, option, amount, isBudget));
    fragment.append(row);
  }
  deliveryOptions.replaceChildren(fragment);
}

function compareDisplayedValues([remitly, taptap]) {
  if (remitly === null || taptap === null || taka.format(remitly) === taka.format(taptap)) return null;
  return remitly > taptap ? "remitly" : "taptap";
}

function comparisonSegment(label, rangeWinner, currentWinner) {
  const segment = document.createElement("div");
  segment.className = "comparison-segment";
  const name = document.createElement("strong");
  name.textContent = providerNames[rangeWinner] ?? "Same value";
  segment.append(label, name);
  if (rangeWinner && currentWinner) {
    segment.dataset.standing = rangeWinner === currentWinner ? "higher" : "lower";
    if (segment.dataset.standing === "higher") {
      const marker = document.createElement("span");
      marker.className = "comparison-current";
      marker.textContent = "At your amount";
      segment.append(marker);
    }
  }
  return segment;
}

function compareQuotes(first, second, isBudget) {
  const rateGap = second.rate - first.rate;
  // A fixed budget compares rate × (budget − fee). A fixed send amount
  // compares rate / (send amount + fee) after cancelling the common amount.
  const feeAdvantage = isBudget
    ? second.rate * second.fee - first.rate * first.fee
    : first.rate * second.fee - second.rate * first.fee;
  const threshold = rateGap === 0 ? null : feeAdvantage / rateGap;
  const larger = rateGap > 0 ? "taptap" : "remitly";
  const minimum = isBudget ? Math.max(first.fee, second.fee) : 0;
  if (threshold > minimum) {
    return { threshold, smaller: larger === "remitly" ? "taptap" : "remitly", larger };
  }
  const winner = rateGap !== 0 ? larger : feeAdvantage > 0 ? "remitly" : feeAdvantage < 0 ? "taptap" : null;
  return { threshold: null, larger: winner };
}

function renderComparison(quotes, effectiveRates, winner, isBudget) {
  const [first, second] = quotes;
  comparisonBand.hidden = !(first && second);
  comparisonFigure.hidden = comparisonBand.hidden;
  comparisonThreshold.hidden = true;
  comparisonReference.hidden = true;
  if (!first || !second) {
    comparisonPlot = null;
    comparisonResult.textContent = "Both provider quotes are needed to compare.";
    return;
  }

  const comparison = compareQuotes(first, second, isBudget);
  const { threshold, smaller, larger } = comparison;
  comparisonPlot = { quotes, isBudget, ...comparison };
  comparisonXAxis.textContent = isBudget ? "Total budget (USD)" : "Amount to send (USD)";
  const basis = isBudget ? "total budgets" : "send amounts";
  comparisonChart.setAttribute("aria-label", `Remitly and Taptap Send value for ${basis} from $20 to $1,000`);
  drawComparisonChart();
  if (threshold) {
    comparisonThreshold.hidden = false;
    const label = threshold < 0.01 ? "under $0.01" : usd.format(threshold);
    comparisonThreshold.textContent = `Estimated break-even · ${label} ${isBudget ? "budget" : "sent"}`;
    comparisonBand.replaceChildren(
      comparisonSegment("Below break-even", smaller, winner),
      comparisonSegment("Above break-even", larger, winner),
    );
  } else {
    comparisonBand.replaceChildren(comparisonSegment(isBudget ? "When both can send" : "At any send amount", larger, winner));
  }
  comparisonReference.hidden = first.flatFee && second.flatFee;

  const [remitly, taptap] = effectiveRates;
  if (remitly === null || taptap === null) {
    comparisonResult.textContent = "";
    return;
  }
  const amount = usd.format(sendAmount.valueAsNumber);
  if (isBudget) {
    comparisonResult.textContent = winner
      ? `With a ${amount} budget, ${providerNames[winner]} delivers more BDT.`
      : `With a ${amount} budget, both deliver the same estimated payout.`;
    return;
  }
  comparisonResult.textContent = winner
    ? `At ${amount} sent, ${providerNames[winner]} gives you more BDT per dollar.`
    : `At ${amount} sent, both round to the same BDT per dollar.`;
}

function drawComparisonChart() {
  if (!comparisonPlot || !comparisonChart.clientWidth) return;
  const { quotes, threshold, smaller, larger, isBudget } = comparisonPlot;
  const start = comparisonMin;
  const end = comparisonMax;
  const enteredAmount = sendAmount.validity.valid ? sendAmount.valueAsNumber : null;
  const outOfRange = enteredAmount !== null && (enteredAmount < start || enteredAmount > end);
  comparisonRangeNote.hidden = !outOfRange;
  comparisonRangeNote.textContent = `Your ${isBudget ? "budget" : "send amount"} is outside the chart’s $20–$1,000 range.`;
  const current = outOfRange ? null : enteredAmount;
  const crossover = threshold >= start && threshold <= end ? threshold : null;
  const projectedRate = (quote, amount) => {
    const sent = isBudget ? Math.max(0, amount - quote.fee) : amount;
    const cost = isBudget ? amount : amount + quote.fee;
    return sent * quote.rate * (incentive.checked ? 1.025 : 1) / cost;
  };
  const min = Math.min(...quotes.map((quote) => projectedRate(quote, start)));
  const max = Math.max(...quotes.map((quote) => projectedRate(quote, end)));
  const padding = Math.max((max - min) * 0.07, 0.05);
  const low = Math.max(0, min - padding);
  const high = low === 0 ? Math.ceil((max + padding) / 20) * 20 : max + padding;

  const width = comparisonChart.clientWidth;
  const height = comparisonChart.clientHeight;
  const scale = window.devicePixelRatio || 1;
  comparisonChart.width = Math.round(width * scale);
  comparisonChart.height = Math.round(height * scale);
  const context = comparisonChart.getContext("2d");
  context.scale(scale, scale);
  context.font = "12px ui-monospace, monospace";
  const styles = getComputedStyle(comparisonChart);
  const color = (name) => styles.getPropertyValue(name).trim();
  const { left, top } = comparisonMargins;
  const right = width - comparisonMargins.right;
  const bottom = height - comparisonMargins.bottom;
  const x = (amount) => left + (amount - start) / (end - start) * (right - left);
  const y = (rate) => bottom - (rate - low) / (high - low) * (bottom - top);

  context.strokeStyle = color("--line");
  context.fillStyle = color("--muted");
  context.textAlign = "right";
  for (let index = 0; index <= 4; index++) {
    const value = low + (high - low) * index / 4;
    const row = y(value);
    context.fillText(taka.format(value), left - 7, row + 4);
    context.beginPath();
    context.moveTo(left, row);
    context.lineTo(right, row);
    context.stroke();
  }

  const ticks = width >= 400 ? [start, 250, 500, 750, end] : [start, 500, end];
  for (const amount of ticks) {
    context.textAlign = amount === start ? "left" : amount === end ? "right" : "center";
    context.fillText(usd.format(amount).replace(/\.00$/, ""), x(amount), height - 6);
  }

  const markers = [
    [current, "Your amount", 13, [2, 3]],
    [crossover, "Break-even", 29, [5, 4]],
  ];
  for (const [amount, label, labelY, dash] of markers) {
    if (amount === null) continue;
    const column = x(amount);
    const labelWidth = context.measureText(label).width;
    context.textAlign = "center";
    context.fillText(label, Math.max(labelWidth / 2 + 2, Math.min(width - labelWidth / 2 - 2, column)), labelY);
    context.strokeStyle = color("--muted");
    context.setLineDash(dash);
    context.beginPath();
    context.moveTo(column, top - 5);
    context.lineTo(column, bottom);
    context.stroke();
  }

  const ranges = crossover
    ? [[start, crossover, smaller], [crossover, end, larger]]
    : [[start, end, threshold > end ? smaller : larger]];
  for (const [index, provider] of providers.entries()) {
    const quote = quotes[index];
    context.lineWidth = 2.5;
    context.setLineDash(index === 0 ? [] : [7, 4]);
    for (const [rangeStart, to, winner] of ranges) {
      const from = isBudget ? Math.max(rangeStart, quote.fee) : rangeStart;
      if (from >= to) continue;
      context.strokeStyle = winner ? color(winner === provider ? "--higher" : "--lower") : color("--muted");
      context.beginPath();
      context.moveTo(x(from), y(projectedRate(quote, from)));
      for (let step = 1; step <= 100; step++) {
        const amount = from + (to - from) * (step / 100) ** 2;
        context.lineTo(x(amount), y(projectedRate(quote, amount)));
      }
      context.stroke();
    }
  }
  if (crossover) {
    context.setLineDash([]);
    context.lineWidth = 1.5;
    context.fillStyle = color("--surface");
    context.strokeStyle = color("--ink");
    context.beginPath();
    context.arc(x(crossover), y(projectedRate(quotes[0], crossover)), 4, 0, 2 * Math.PI);
    context.fill();
    context.stroke();
  }
  comparisonTooltip.hidden = comparisonCursor === null;
  if (comparisonCursor !== null) {
    const column = x(comparisonCursor);
    context.setLineDash([2, 3]);
    context.lineWidth = 1;
    context.strokeStyle = color("--ink");
    context.beginPath();
    context.moveTo(column, top);
    context.lineTo(column, bottom);
    context.stroke();
    context.setLineDash([]);
    for (const quote of quotes) {
      if (isBudget && comparisonCursor <= quote.fee) continue;
      context.fillStyle = color("--ink");
      context.beginPath();
      context.arc(column, y(projectedRate(quote, comparisonCursor)), 3, 0, 2 * Math.PI);
      context.fill();
    }
    renderComparisonTooltip(quotes, column, isBudget);
  }
}

function renderComparisonTooltip(quotes, column, isBudget) {
  const values = quotes.map((quote) => {
    const transfer = estimate(comparisonCursor, quote.fee, quote.rate, incentive.checked, isBudget);
    return transfer ? transfer.total / transfer.cost : null;
  });
  const winner = compareDisplayedValues(values);
  comparisonTooltipAmount.textContent = `${usd.format(comparisonCursor)} ${isBudget ? "budget" : "sent"}`;
  for (const [index, element] of tooltipValues.entries()) {
    element.textContent = values[index] === null ? "Unavailable" : taka.format(values[index]);
    element.dataset.standing = winner ? (winner === providers[index] ? "higher" : "lower") : "";
  }
  positionChartTooltip(comparisonTooltip, comparisonChart, column);
}

function positionChartTooltip(tooltip, canvas, column) {
  const rightmost = canvas.clientWidth - tooltip.offsetWidth;
  const left = column + 12 <= rightmost ? column + 12 : column - tooltip.offsetWidth - 12;
  tooltip.style.setProperty("--tooltip-x", `${Math.max(0, Math.min(left, rightmost))}px`);
}

function setComparisonCursor(amount, announce = false) {
  if (amount !== comparisonCursor) {
    comparisonCursor = amount;
    drawComparisonChart();
  }
  if (announce && amount !== null) {
    const [first, second] = tooltipValues;
    comparisonAnnouncement.textContent = `${comparisonTooltipAmount.textContent}. Remitly ${first.textContent}, Taptap Send ${second.textContent} BDT per USD paid.`;
  }
}

function bindChartPointerControls(canvas, margins, explore, clear) {
  const canHover = window.matchMedia("(any-hover: hover)");
  let activeTouch = null;
  let gesture = null;

  function update(point, isTouch = false) {
    const rect = canvas.getBoundingClientRect();
    const column = (point.clientX - rect.left) * canvas.clientWidth / rect.width;
    const row = (point.clientY - rect.top) * canvas.clientHeight / rect.height;
    const right = canvas.clientWidth - margins.right;
    if (!isTouch &&
        (column < margins.left || column > right || row < margins.top || row > canvas.clientHeight - margins.bottom)) {
      clear();
      return;
    }
    const clamped = Math.max(margins.left, Math.min(right, column));
    explore(clamped, (clamped - margins.left) / (right - margins.left));
  }

  canvas.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary || (event.pointerType === "mouse" && !canHover.matches)) return;
    const isTouch = event.pointerType === "touch";
    if (isTouch) activeTouch = event.pointerId;
    if (!gesture) update(event, isTouch);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (gesture) return;
    const isTouch = event.pointerType === "touch";
    if (isTouch ? event.pointerId === activeTouch : canHover.matches) update(event, isTouch);
  });
  canvas.addEventListener("pointerup", (event) => {
    if (event.pointerId === activeTouch) activeTouch = null;
  });
  canvas.addEventListener("pointercancel", (event) => {
    if (event.pointerId !== activeTouch) return;
    activeTouch = null;
    if (!gesture) clear();
  });
  canvas.addEventListener("pointerleave", (event) => {
    if (event.pointerType !== "touch" && canHover.matches) clear();
  });

  // Keep using touch coordinates when the browser cancels its parallel pointer stream.
  canvas.addEventListener("touchstart", (event) => {
    if (event.touches.length !== 1) {
      gesture = null;
      activeTouch = null;
      clear();
      return;
    }
    const touch = event.touches[0];
    gesture = { id: touch.identifier, x: touch.clientX, y: touch.clientY, dragging: false };
    update(touch, true);
  }, { passive: true });
  canvas.addEventListener("touchmove", (event) => {
    const touch = event.touches[0];
    if (!gesture || event.touches.length !== 1 || touch.identifier !== gesture.id) return;
    if (!gesture.dragging) {
      const dx = Math.abs(touch.clientX - gesture.x);
      const dy = Math.abs(touch.clientY - gesture.y);
      if (Math.max(dx, dy) < 5) return;
      if (dy >= dx) {
        gesture = null;
        activeTouch = null;
        clear();
        return;
      }
      gesture.dragging = true;
    }
    if (event.cancelable) event.preventDefault();
    update(touch, true);
  }, { passive: false });
  canvas.addEventListener("touchend", () => { gesture = null; });
  canvas.addEventListener("touchcancel", () => {
    gesture = null;
    activeTouch = null;
    clear();
  });
  canvas.addEventListener("blur", clear);
  document.addEventListener("pointerdown", (event) => {
    if (!canvas.contains(event.target)) clear();
  });
}

bindChartPointerControls(comparisonChart, comparisonMargins, (_, fraction) => {
  setComparisonCursor(Math.round(comparisonMin + fraction * (comparisonMax - comparisonMin)));
}, () => setComparisonCursor(null));
comparisonChart.addEventListener("keydown", (event) => {
  const current = comparisonCursor ?? Math.round(sendAmount.valueAsNumber || comparisonMin);
  const step = event.shiftKey ? 10 : 1;
  const amounts = {
    ArrowLeft: current - step, ArrowRight: current + step,
    Home: comparisonMin, End: comparisonMax, Escape: null,
  };
  if (!Object.hasOwn(amounts, event.key)) return;
  event.preventDefault();
  const amount = amounts[event.key];
  setComparisonCursor(amount === null ? null : Math.max(comparisonMin, Math.min(comparisonMax, amount)), true);
});

function renderCards() {
  const dates = Object.keys(snapshot.days).sort().reverse();
  const isBudget = budgetMode.checked;
  const amount = sendAmount.validity.valid ? sendAmount.valueAsNumber : null;
  amountLabel.textContent = isBudget ? "Total budget (including fees)" : "Amount to send";
  feeNote.textContent = isBudget
    ? "Each provider’s fee comes out of the total budget."
    : "You pay the transfer fee on top of the amount you send.";
  walletField.hidden = method.value !== "mobile";
  remitlyFeeLabel.textContent = method.value === "cash" ? "Transfer fee" : "Fixed transfer fee";
  let indicativeFee = false;
  let insufficientBudget = false;
  const quotes = [];
  const transfers = [];
  const payouts = [];
  const effectiveRates = [];
  for (const name of providers) {
    const { record, quote } = latestQuote(dates, name);
    const card = cards[name];
    card.querySelector(".rate").textContent = quote ? `1 USD = ${rateFormat.format(quote.rate)} BDT` : "Rate unavailable";
    const quoteTime = card.querySelector(".quote-time");
    quoteTime.replaceChildren();
    if (record) {
      const details = document.createElement("span");
      details.textContent = [quote.option, snapshot.checks[name] === false ? "Latest refresh failed" : ""]
        .filter(Boolean).join(" · ");
      if (details.textContent) quoteTime.append(details);
      quoteTime.append(lastChecked(record));
    } else {
      quoteTime.textContent = "Waiting for first provider quote";
    }
    const transfer = quote && amount !== null
      ? estimate(amount, quote.fee, quote.rate, incentive.checked, isBudget)
      : null;
    const effectiveRate = transfer ? transfer.total / transfer.cost : null;
    quotes.push(quote);
    transfers.push(transfer);
    payouts.push(transfer?.total ?? null);
    effectiveRates.push(effectiveRate);
    indicativeFee ||= Boolean(transfer && !quote.flatFee && transfer.sent !== 100);
    insufficientBudget ||= Boolean(isBudget && quote && sendAmount.validity.valid && !transfer);
    card.querySelector("[data-budget-only]").hidden = !isBudget;
    card.querySelector('[data-value="sent"]').textContent = transfer ? usd.format(transfer.sent) : "—";
    card.querySelector('[data-value="fee"]').textContent = quote ? usd.format(quote.fee) : "—";
    card.querySelector('[data-value="cost"]').textContent = transfer ? usd.format(transfer.cost) : "—";
    for (const key of ["converted", "bonus", "total"]) {
      card.querySelector(`[data-value="${key}"]`).textContent = transfer ? `${taka.format(transfer[key])} BDT` : "—";
    }
    card.querySelector('[data-value="effective-rate"]').textContent =
      effectiveRate === null ? "—" : taka.format(effectiveRate);
  }
  renderTransferSummary(transfers);
  renderDeliveryOptions(dates, amount, isBudget);
  const payoutWinner = compareDisplayedValues(payouts);
  const effectiveRateWinner = compareDisplayedValues(effectiveRates);
  for (const name of providers) {
    const card = cards[name];
    for (const [field, winner] of [["total", payoutWinner], ["effective-rate", effectiveRateWinner]]) {
      card.querySelector(`[data-value="${field}"]`).dataset.standing =
        winner ? (winner === name ? "higher" : "lower") : "";
    }
  }
  renderComparison(quotes, effectiveRates, isBudget ? payoutWinner : effectiveRateWinner, isBudget);
  const messages = [];
  if (dataUnavailable) messages.push("Could not load rate data.");
  if (refreshFailed) messages.push("A refresh failed. Last available quotes are shown.");
  if (!sendAmount.validity.valid) messages.push("Enter an amount from $0.01 to $100,000 with up to two decimal places.");
  if (insufficientBudget) messages.push("The total budget must exceed a provider’s fee for a transfer estimate.");
  if (indicativeFee) messages.push("A variable fee shown is based on a $100 reference transfer.");
  status.textContent = messages.join(" ");
}

function chartRows() {
  return Object.entries(snapshot.days).sort(([a], [b]) => a.localeCompare(b)).map(([date, records]) => ({
    date, timestamp: Date.parse(date),
    rates: providers.map((name) => selectedQuote(records[name], name)?.rate ?? null),
  }));
}

function renderHistory() {
  const rows = chartRows();
  const fragment = document.createDocumentFragment();
  for (const row of [...rows].reverse()) {
    const tr = document.createElement("tr");
    for (const value of [row.date, ...row.rates.map((rate) => rate === null ? "—" : rateFormat.format(rate))]) {
      const cell = document.createElement("td");
      cell.textContent = value;
      tr.append(cell);
    }
    fragment.append(tr);
  }
  history.replaceChildren(fragment);
  renderChart(rows);
}

function renderChart(rows = chartRows()) {
  const latestRows = rows.slice(-30);
  const values = latestRows.flatMap((row) => row.rates).filter((rate) => rate !== null);
  chart.hidden = !values.length;
  empty.hidden = Boolean(values.length);
  if (!values.length) {
    historyHoverRows = [];
    historyCursor = null;
    historyTooltip.hidden = true;
    return;
  }
  const width = chart.clientWidth;
  const height = chart.clientHeight;
  const scale = window.devicePixelRatio || 1;
  chart.width = Math.round(width * scale);
  chart.height = Math.round(height * scale);
  const context = chart.getContext("2d");
  context.scale(scale, scale);

  const { left, top } = historyMargins;
  const right = width - historyMargins.right;
  const bottom = height - historyMargins.bottom;
  const low = Math.floor((Math.min(...values) - 0.05) * 10) / 10;
  const high = Math.ceil((Math.max(...values) + 0.05) * 10) / 10;
  const first = latestRows[0].timestamp;
  const last = latestRows.at(-1).timestamp;
  const x = (time) => first === last ? (left + right) / 2 : left + (time - first) / (last - first) * (right - left);
  const y = (rate) => bottom - (rate - low) / (high - low) * (bottom - top);
  historyHoverRows = latestRows.filter((row) => row.rates.some((rate) => rate !== null))
    .map((row) => ({ ...row, column: x(row.timestamp) }));
  const hovered = historyHoverRows.find((row) => row.timestamp === historyCursor);
  historyCursor = hovered?.timestamp ?? null;
  historyTooltip.hidden = !hovered;

  const colors = getComputedStyle(chart);
  context.font = "12px ui-monospace, monospace";
  context.fillStyle = colors.getPropertyValue("--muted").trim();
  context.strokeStyle = colors.getPropertyValue("--line").trim();
  for (const rate of [low, (low + high) / 2, high]) {
    const line = y(rate);
    context.textAlign = "right";
    context.fillText(taka.format(rate), left - 8, line + 4);
    context.beginPath();
    context.moveTo(left, line);
    context.lineTo(right, line);
    context.stroke();
  }
  const labels = first === last ? [first] : [first, last];
  for (const [index, timestamp] of labels.entries()) {
    context.textAlign = labels.length === 1 ? "center" : index === 0 ? "left" : "right";
    context.fillText(dayFormat.format(timestamp), x(timestamp), height - 6);
  }
  if (hovered) {
    context.strokeStyle = colors.getPropertyValue("--muted").trim();
    context.setLineDash([2, 3]);
    context.beginPath();
    context.moveTo(hovered.column, top);
    context.lineTo(hovered.column, bottom);
    context.stroke();
    historyTooltipDate.textContent = historyDateFormat.format(hovered.timestamp);
    for (const [index, element] of historyTooltipValues.entries()) {
      const rate = hovered.rates[index];
      element.textContent = rate === null ? "—" : rateFormat.format(rate);
    }
    positionChartTooltip(historyTooltip, chart, hovered.column);
  }
  const series = providers.map((name, index) => ({
    color: colors.getPropertyValue(`--${name}`).trim(),
    points: latestRows.map(({ timestamp, rates }) => rates[index] === null
      ? null : { timestamp, x: x(timestamp), y: y(rates[index]) }),
  }));
  for (const [index, { color, points }] of series.entries()) {
    context.strokeStyle = color;
    context.lineWidth = 2;
    context.setLineDash(index === 0 ? [] : [6, 4]);
    let previous = null;
    for (const point of points) {
      if (point && previous && point.timestamp - previous.timestamp === 86400000) {
        context.beginPath();
        context.moveTo(previous.x, previous.y);
        context.lineTo(point.x, point.y);
        context.stroke();
      }
      previous = point;
    }
  }

  // Draw markers on top of both lines. An open diamond leaves a shared circle visible.
  context.setLineDash([]);
  for (const [index, { color, points }] of series.entries()) {
    context.fillStyle = context.strokeStyle = color;
    for (const { x, y } of points.filter(Boolean)) {
      context.beginPath();
      if (index === 0) {
        context.arc(x, y, 4.5, 0, Math.PI * 2);
        context.fill();
      } else {
        const radius = 7.5;
        context.lineWidth = 1.5;
        context.moveTo(x, y - radius);
        context.lineTo(x + radius, y);
        context.lineTo(x, y + radius);
        context.lineTo(x - radius, y);
        context.closePath();
        context.stroke();
      }
    }
  }
}

function setHistoryCursor(row, announce = false) {
  const timestamp = row?.timestamp ?? null;
  if (timestamp !== historyCursor) {
    historyCursor = timestamp;
    renderChart();
  }
  if (announce && row) {
    const rates = row.rates.map((rate, index) => {
      const value = rate === null ? "no recorded rate" : `${rateFormat.format(rate)} BDT per USD`;
      return `${providerNames[providers[index]]}, ${value}`;
    });
    historyAnnouncement.textContent = `${historyDateFormat.format(timestamp)}. ${rates.join(". ")}.`;
  }
}

bindChartPointerControls(chart, historyMargins, (column) => {
  if (!historyHoverRows.length) return;
  const nearest = historyHoverRows.reduce((best, row) =>
    Math.abs(row.column - column) < Math.abs(best.column - column) ? row : best);
  setHistoryCursor(nearest);
}, () => setHistoryCursor(null));
chart.addEventListener("keydown", (event) => {
  if (!historyHoverRows.length) return;
  const index = historyHoverRows.findIndex((row) => row.timestamp === historyCursor);
  const last = historyHoverRows.length - 1;
  const indices = {
    ArrowLeft: index < 0 ? last : index - 1,
    ArrowRight: index < 0 ? last : index + 1,
    Home: 0, End: last, Escape: null,
  };
  if (!Object.hasOwn(indices, event.key)) return;
  event.preventDefault();
  const next = indices[event.key];
  setHistoryCursor(next === null ? null : historyHoverRows[Math.max(0, Math.min(last, next))], true);
});

async function loadRates() {
  try {
    const response = await fetch("rates.json", { cache: "no-store" });
    if (!response.ok) throw new Error("Rate data unavailable");
    snapshot = await response.json();
    const dates = Object.keys(snapshot.days).sort().reverse();
    for (const option of wallet.options) {
      const date = dates.find((day) => walletQuote(snapshot.days[day].taptap, option));
      const quote = walletQuote(snapshot.days[date]?.taptap, option);
      const fee = quote && (quote.fee === 0 ? "No fee" : usd.format(quote.fee));
      const label = option.dataset.label;
      option.textContent = fee ? `${label} · ${fee}` : label;
    }
    dataUnavailable = false;
  } catch {
    dataUnavailable = true;
  }
  renderCards();
  renderHistory();
}

sendAmount.addEventListener("input", renderCards);
for (const option of document.querySelectorAll('input[name="amount-mode"]')) {
  option.addEventListener("change", renderCards);
}
incentive.addEventListener("change", renderCards);
function renderSelection() {
  renderCards();
  renderHistory();
}
method.addEventListener("change", renderSelection);
wallet.addEventListener("change", renderSelection);
new ResizeObserver(() => renderChart()).observe(chart.parentElement);
new ResizeObserver(drawComparisonChart).observe(comparisonFigure);
refresh.addEventListener("click", async () => {
  if (loading) return;
  loading = refresh.disabled = true;
  refresh.textContent = "Refreshing…";
  try {
    const response = await fetch("__refresh", { method: "POST", headers: { "X-Tracker-Refresh": "1" } });
    refreshFailed = !response.ok;
  } catch {
    refreshFailed = true;
  } finally {
    await loadRates();
    loading = refresh.disabled = false;
    refresh.textContent = "Refresh now";
  }
});

void loadRates();
setInterval(loadRates, 60_000);
if (["localhost", "127.0.0.1"].includes(location.hostname)) {
  fetch("__refresh", { method: "HEAD" }).then((response) => {
    refresh.hidden = response.status !== 204;
  }).catch(() => {});
}
