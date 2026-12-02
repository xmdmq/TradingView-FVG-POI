const assert = require('node:assert/strict');
const fs = require('node:fs');
const { PineTS } = require('pinets');
const code = fs.readFileSync('./outputs/tradingview-fvg-poi-levels-v2.pine', 'utf8');
const hour = 3600000;
const monday = Date.UTC(2026, 9, 5);

function makeBars(prices, duration = 4 * hour, start = monday) {
    return prices.map(([open, high, low, close], index) => ({
        open, high, low, close, volume: 100,
        openTime: start + index * duration,
        closeTime: start + (index + 1) * duration,
    }));
}

function configure(defaults) {
    let result = code;
    for (const [input, value] of Object.entries(defaults)) {
        const pattern = new RegExp('(' + input + ' = input\\.\\w+\\()([^,]+)');
        assert.match(result, pattern);
        result = result.replace(pattern, (_, declaration) => declaration + value);
    }
    return result;
}

function mirror([open, high, low, close]) {
    return [200 - open, 200 - low, 200 - high, 200 - close];
}

async function boxes(prices, defaults) {
    const start = prices.length > 500 ? Date.UTC(2020, 0, 6) : monday;
    const result = await new PineTS(makeBars(prices, 4 * hour, start)).run(configure({ showDay: false, showWeek: false, ...defaults }));
    assert.equal(result.plots.__lines__.data[0].value.length, 0);
    return result.plots.__boxes__.data[0].value;
}

async function main() {
    const beforeFvg = Array.from({ length: 30 }, () => [100, 101, 99, 100]);
    const formed = [...beforeFvg, [100, 115, 100, 112], [113, 116, 111, 114]];
    const partial = [...formed, [111, 114, 107, 110]];
    const half = [...partial, [110, 113, 105, 109]];
    const filled = [...half, [109, 112, 101, 107]];
    const fvgConfig = { showPoi: false, impulseAtr: 0, minGapAtr: 0 };
    for (const bullish of [true, false]) {
        const scenario = bullish ? bars => bars : bars => bars.map(mirror);
        const specificGap = results => results.find(result => result.left === formed.length - 3);
        const first = specificGap(await boxes(scenario(formed), fvgConfig));
        assert.deepEqual([first.top, first.bottom], bullish ? [111, 101] : [99, 89]);
        const shrunk = specificGap(await boxes(scenario(partial), fvgConfig));
        assert.deepEqual([shrunk.top, shrunk.bottom], bullish ? [107, 101] : [99, 93]);
        assert.equal(shrunk.right, partial.length - 1 + 12);
        assert.equal(specificGap(await boxes(scenario(partial), { ...fvgConfig, fvgFill: 0 })), undefined);
        assert.equal(specificGap(await boxes(scenario(half), { ...fvgConfig, fvgFill: 50 })), undefined);
        assert.equal(specificGap(await boxes(scenario(filled), fvgConfig)), undefined);
    }
    console.log('FVG: both directions, shrink, all three fill thresholds and projection passed.');

    const beforePoi = Array.from({ length: 30 }, () => [110, 111, 109, 110]);
    const departed = [...beforePoi, [104, 110, 100, 106], [110, 112, 108, 111]];
    const fresh = [...departed, [109, 112, 106, 110]];
    const earlyTest = [...departed, [107, 112, 103, 109]];
    const laterTest = [...fresh, [107, 112, 103, 109]];
    const broken = [...laterTest, [104, 108, 98, 99]];
    const poiConfig = { showFvg: false, pivotBars: 2, minWickAtr: 0 };
    for (const bullish of [true, false]) {
        const scenario = bullish ? bars => bars : bars => bars.map(mirror);
        const specificPoi = results => results.find(result => result.left === fresh.length - 1 && (bullish ? result.bottom === 100 : result.top === 100));
        const first = specificPoi(await boxes(scenario(fresh), poiConfig));
        assert.equal(first.border_color, bullish ? '#32EB91' : '#FF5369');
        assert.equal(first.text, '');
        assert.match(first.border_style, /solid/);
        for (const tested of [earlyTest, laterTest]) {
            const result = specificPoi(await boxes(scenario(tested), poiConfig));
            assert.equal(result.border_color, bullish ? '#438051' : '#A24B51');
            assert.match(result.border_style, /dashed/);
            assert.equal(specificPoi(await boxes(scenario(tested), { ...poiConfig, hideTested: true })), undefined);
        }
        assert.equal(specificPoi(await boxes(scenario(broken), poiConfig)), undefined);
    }
    console.log('POI: both directions, fresh and tested colors, pre-confirmation retest, hide and breach passed.');

    const oldDays = makeBars(Array.from({ length: 24 }, (_, i) => [100, 102 + i, 99 - i, 101]), 24 * hour);
    const oldWeeks = makeBars(Array.from({ length: 4 }, (_, i) => [100, 142 + i, 59 - i, 101]), 168 * hour);
    const chart = makeBars(Array.from({ length: 141 }, () => [100, 101, 99, 100]));
    const feeds = { '240': chart, 'D': oldDays, '1D': oldDays, 'W': oldWeeks, '1W': oldWeeks };
    const provider = {
        async getMarketData(ticker, timeframe) {
            assert.ok(feeds[timeframe], 'Unrecognized timeframe ' + timeframe);
            return feeds[timeframe];
        },
        async getSymbolInfo() {
            return { ticker: 'TEST', tickerid: 'TEST:TEST', timezone: 'UTC', mintick: 0.01, session: '24x7' };
        },
        configure() {},
    };
    const levelResult = await new PineTS(provider, 'TEST:TEST', '240', chart.length).run(configure({ showFvg: false, showPoi: false }));
    const labels = levelResult.plots.__labels__.data[0].value;
    const last = chart.length - 1;
    assert.equal(labels.length, 4);
    assert.deepEqual(labels.map(({x, y, color, style}) => [x, y, color, style]), [
        [last + 3, 124, '#FF5265', 'style_circle'],
        [last + 3, 77, '#31DC78', 'style_circle'],
        [last + 5, 144, '#FF5265', 'style_circle'],
        [last + 5, 57, '#31DC78', 'style_circle'],
    ]);
    console.log('Levels: four previous-period markers with exact price, direction and offset passed.');

    const longtime = Array.from({ length: 10000 }, (_, index) => {
        const base = 100 + 6 * Math.sin(index / 7) + 3 * Math.sin(index / 2.5);
        return [base - 0.3, base + 0.6, base - 0.6, base + 0.3];
    });
    const rising = Array.from({ length: 10 }, (_, index) => {
        const base = 110 + index * 3;
        return [base, base + 2, base - 0.5, base + 1.5];
    });
    const boundedGaps = await boxes([...longtime.slice(0, -10), ...rising], { showPoi: false, historyBars: 50, maxFvg: 2 });
    assert.equal(boundedGaps.length, 2);
    const boundedPois = await boxes(longtime, { showFvg: false, historyBars: 50, maxPoi: 1 });
    assert.equal(boundedPois.length, 1);
    assert.ok([...boundedGaps, ...boundedPois].every(zone => zone.left >= longtime.length - 52));
    console.log('Performance settings: active object caps and 50-bar window passed on 10,000 candles.');
}

main().catch(error => {
    console.error(error.stack.split('\n').slice(0, 18).join('\n'));
    process.exitCode = 1;
});
