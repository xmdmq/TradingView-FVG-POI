const fs = require('node:fs');
const assert = require('node:assert/strict');
const { PineTS } = require('pinets');
const source = fs.readFileSync('./outputs/tradingview-fvg-poi-levels-v3.pine', 'utf8');
const start = Date.UTC(2000, 0, 1);
function fixture(frame) {
    const stamp = i => frame === 'M' ? Date.UTC(2000, i, 1) :
        start + i * ({W: 10080, D: 1440, '240': 240, '60': 60, '5': 5, '1': 1}[frame]) * 60000;
    return Array.from({length:32}, (_, i) => ({
        open:102, close:103, high:i === 17 ? 120 : 105, low:i === 0 ? 65 : i === 10 ? 80 : 100,
        openTime:stamp(i), closeTime:stamp(i+1), volume:100
    }));
}
async function run() {
    for (const frame of ['1','5','60','240','D','W','M']) {
        const bars = fixture(frame);
        const {plots} = await new PineTS(bars, 'TEST', frame).run(source);
        const labels = plots.__labels__.data[0].value;
        assert.deepEqual(labels.map(({x,y})=>[x,y]), [[17,120],[0,65]]);
        for (const [name, index, price] of [['Вершины',17,120],['Впадины',10,80]]) {
            const plot = plots[name];
            const hits = plot.data.filter(p=>p.value===price);
            assert.equal(hits.length,1);
            const point = hits[0];
            const offset = point.options?.offset ?? plot.options?.offset;
            assert.equal(offset,-3);
            assert.equal(point.time,bars[index+3].openTime);
        }
        const zones = plots.__boxes__.data[0].value;
        assert.ok(zones.some(z=>z.left===10 && z.bottom===80 && z.top===102));
        assert.ok(zones.some(z=>z.left===17 && z.top===120 && z.bottom===103));
        assert.ok(zones.every(z=>z.right===31));
        console.log(frame, 'OK');
    }
    for(const [mode, expected] of [['У прошлой свечи', [[30,105],[30,100]]], ['Выключить',[]]]) {
        const modified = source.replace('input.string("За всю выбранную историю"', 'input.string("'+mode+'"');
        const result = await new PineTS(fixture('W'),'TEST','W').run(modified);
        assert.deepEqual(result.plots.__labels__.data[0].value.map(({x,y})=>[x,y]),expected);
    }
    for(const bullish of [true,false]) {
        const prefix = fixture('60').map(()=>[100,101,99,100]);
        const gap = [...prefix,[100,115,100,112],[113,116,111,114],[111,114,107,110]];
        for (const filled of [false,true]) {
            const seq = filled ? [...gap,[109,112,101,107]] : gap;
            const bars = seq.map(([o,h,l,c],i)=>{
                const [open,high,low,close]=bullish?[o,h,l,c]:[200-o,200-l,200-h,200-c];
                return {open,high,low,close,volume:100,openTime:start+i*3600000,closeTime:start+(i+1)*3600000};
            });
            const {plots} = await new PineTS(bars,'TEST','60').run(source);
            const remaining=plots.__boxes__.data[0].value.find(z=>z.left===31 && z.text.startsWith('FVG'));
            if(filled) assert.equal(remaining, undefined);
            else assert.deepEqual([remaining.top,remaining.bottom,remaining.right],bullish?[107,101,34]:[99,93,34]);
        }
    }
    console.log('Optional extremes, bull/bear FVG partial and full fill OK.');
}
run().catch(e=>{console.error(e.stack.split('\n').slice(0,12).join('\n'));process.exitCode=1;});
