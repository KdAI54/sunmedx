import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateChecklistProgress,
  formatDaysCountdown,
  getChecklistStepsForTemplate,
  getMeasurementZone,
  getPmUrgency,
  isStepCompleted,
  isStepOutOfTolerance,
  type PmStepResponse,
} from './pmChecklists';

test('getChecklistStepsForTemplate returns ventilator 5-type steps and falls back cleanly', () => {
  const ventSteps = getChecklistStepsForTemplate('CHK-VENT-800');
  assert.equal(ventSteps.length, 7);
  assert.equal(ventSteps[0].type, 'instruction');
  assert.ok(ventSteps.some((s) => s.type === 'number' && s.toleranceMin === 480 && s.toleranceMax === 520));
  assert.ok(ventSteps.some((s) => s.type === 'number' && s.toleranceMin === 18 && s.toleranceMax === 22));
  assert.ok(ventSteps.some((s) => s.type === 'pass_fail'));
  assert.ok(ventSteps.some((s) => s.type === 'text'));
  assert.ok(ventSteps.some((s) => s.type === 'photo'));

  const fallback = getChecklistStepsForTemplate('CHK-UNKNOWN-999');
  assert.ok(fallback.length >= 6);
});

test('isStepOutOfTolerance and getMeasurementZone flag out-of-range and 10% near-limit readings', () => {
  const ventSteps = getChecklistStepsForTemplate('CHK-VENT-800');
  const tidalStep = ventSteps.find((s) => s.id === 'vent-2')!;
  assert.equal(tidalStep.toleranceMin, 480);
  assert.equal(tidalStep.toleranceMax, 520);

  assert.equal(isStepOutOfTolerance(tidalStep, ''), false);
  assert.equal(getMeasurementZone(tidalStep, '500'), 'normal');
  assert.equal(getMeasurementZone(tidalStep, '482'), 'near_limit'); // within 10% (4 mL) of 480
  assert.equal(getMeasurementZone(tidalStep, '518'), 'near_limit'); // within 10% (4 mL) of 520
  assert.equal(getMeasurementZone(tidalStep, '475'), 'out_of_range');
  assert.equal(getMeasurementZone(tidalStep, '535'), 'out_of_range');
  assert.equal(isStepOutOfTolerance(tidalStep, '535'), true);
});

test('evaluateChecklistProgress tracks completion, mandatory gates, and out-of-tolerance steps', () => {
  const steps = getChecklistStepsForTemplate('CHK-DEFIB-ALS');
  const responses: Record<string, PmStepResponse> = {};

  const initial = evaluateChecklistProgress(steps, responses);
  assert.equal(initial.completedSteps, 0);
  assert.equal(initial.allMandatoryComplete, false);

  for (const s of steps) {
    if (s.type === 'instruction') responses[s.id] = { stepId: s.id, value: 'CONFIRMED' };
    else if (s.type === 'pass_fail') responses[s.id] = { stepId: s.id, value: 'PASS' };
    else if (s.type === 'number') {
      responses[s.id] = {
        stepId: s.id,
        value: s.id === 'defib-2' ? '240' : '4.5', // 240J is outside [185, 215]
      };
    } else if (s.type === 'text') {
      responses[s.id] = { stepId: s.id, value: 'Battery 96%' };
    } else if (s.type === 'photo') {
      responses[s.id] = { stepId: s.id, value: '', photoDataUrl: 'data:image/png;base64,AAA=' };
    }
  }

  const done = evaluateChecklistProgress(steps, responses);
  assert.equal(done.completedSteps, steps.length);
  assert.equal(done.percent, 100);
  assert.equal(done.allMandatoryComplete, true);
  assert.equal(done.hasOutOfTolerance, true);
  assert.equal(done.hasFailure, true);
  assert.deepEqual(done.outOfToleranceStepIds, ['defib-2']);
});

test('isStepCompleted enforces instruction checkbox, mandatory comment on FAIL, and valid numbers/photos', () => {
  const ventSteps = getChecklistStepsForTemplate('CHK-VENT-800');
  const instrStep = ventSteps.find((s) => s.type === 'instruction')!;
  const pfStep = ventSteps.find((s) => s.type === 'pass_fail')!;
  const numStep = ventSteps.find((s) => s.type === 'number')!;
  const photoStep = ventSteps.find((s) => s.type === 'photo')!;

  assert.equal(isStepCompleted(instrStep, { stepId: instrStep.id, value: '' }), false);
  assert.equal(isStepCompleted(instrStep, { stepId: instrStep.id, value: 'CONFIRMED' }), true);

  assert.equal(isStepCompleted(pfStep, { stepId: pfStep.id, value: 'FAIL' }), false);
  assert.equal(
    isStepCompleted(pfStep, { stepId: pfStep.id, value: 'FAIL', comment: '   ' }),
    false
  );
  assert.equal(
    isStepCompleted(pfStep, { stepId: pfStep.id, value: 'FAIL', comment: 'Alarm volume below 65 dBA' }),
    true
  );

  assert.equal(isStepCompleted(numStep, { stepId: numStep.id, value: 'abc' }), false);
  assert.equal(isStepCompleted(numStep, { stepId: numStep.id, value: '502' }), true);
  assert.equal(isStepCompleted(photoStep, { stepId: photoStep.id, value: '' }), false);
  assert.equal(
    isStepCompleted(photoStep, { stepId: photoStep.id, value: '', photoDataUrl: 'data:image/jpeg;base64,XYZ' }),
    true
  );
});

test('getPmUrgency and formatDaysCountdown classify overdue, due this week, and upcoming accurately', () => {
  const nowMs = Date.parse('2026-12-02T10:00:00.000Z');

  const overdue = getPmUrgency('2026-11-12T10:00:00.000Z', 'OVERDUE', nowMs);
  assert.equal(overdue.urgency, 'OVERDUE');
  assert.equal(overdue.daysRemaining, -20);
  assert.equal(overdue.countdownLabel, '20d overdue');

  const dueWeek = getPmUrgency('2026-12-07T10:00:00.000Z', 'DUE_SOON', nowMs);
  assert.equal(dueWeek.urgency, 'DUE_THIS_WEEK');
  assert.equal(dueWeek.daysRemaining, 5);
  assert.equal(dueWeek.countdownLabel, '5d left');

  const upcoming = getPmUrgency('2026-12-18T10:00:00.000Z', 'SCHEDULED', nowMs);
  assert.equal(upcoming.urgency, 'UPCOMING');
  assert.equal(upcoming.daysRemaining, 16);

  const completed = getPmUrgency('2027-03-02T10:00:00.000Z', 'COMPLETED', nowMs);
  assert.equal(completed.urgency, 'COMPLETED');

  const cd = formatDaysCountdown('2026-12-12T00:00:00.000Z', nowMs);
  assert.equal(cd.days, 10);
  assert.equal(cd.isSoon, true);
  assert.equal(cd.isOverdue, false);
});
