// Feature: division-node-panel, Property 1: Panel opens for any division name
// Validates: Requirements 1.1, 1.2, 1.4

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import * as fc from 'fast-check';
import DivisionNodePanel from '../components/DivisionNodePanel';

vi.mock('../services/api', () => ({
  getDivisionNodes: vi.fn(),
}));

import { getDivisionNodes } from '../services/api';

describe('Property 1: Panel opens for any division name', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders the division name as heading for any non-empty string', async () => {
    // **Validates: Requirements 1.1, 1.2, 1.4**
    await fc.assert(
      fc.asyncProperty(
        fc.string({ minLength: 1, maxLength: 30 }).filter(s => s.trim().length > 0),
        async (divisionName) => {
          getDivisionNodes.mockResolvedValue({
            division: divisionName,
            active_count: 0,
            inactive_count: 0,
            total_count: 0,
            nodes: [],
          });

          render(
            <DivisionNodePanel division={divisionName} onClose={() => {}} />
          );

          await waitFor(() => {
            const headings = screen.getAllByRole('heading');
            const found = headings.some(h => h.textContent === divisionName);
            expect(found).toBe(true);
          });

          cleanup();
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);
});

// Feature: division-node-panel, Property 4: Node list length matches API response
// Validates: Requirements 3.1

describe('Property 4: Node list length matches API response', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders the correct number of node cards matching the API response', async () => {
    // **Validates: Requirements 3.1**
    // Use a counter to generate unique node names within each run
    let counter = 0;
    const nodeArb = fc.record({
      id: fc.string({ minLength: 1, maxLength: 10 }),
      name: fc.string({ minLength: 1, maxLength: 20 }),
      active: fc.boolean(),
      lat: fc.float({ min: -90, max: 90, noNaN: true }),
      lng: fc.float({ min: -180, max: 180, noNaN: true }),
      latest_reading: fc.oneof(
        fc.constant(null),
        fc.record({
          water_level: fc.float({ min: 0, max: 500, noNaN: true }),
          rain: fc.boolean(),
          timestamp: fc.constant('2024-01-01T00:00:00Z'),
        })
      ),
    });

    await fc.assert(
      fc.asyncProperty(
        fc.array(nodeArb, { minLength: 0, maxLength: 20 }),
        async (rawNodes) => {
          // Ensure unique ids and names within this run
          const nodes = rawNodes.map((n, i) => ({
            ...n,
            id: `node-${counter}-${i}`,
            name: `Node ${counter}-${i}`,
          }));
          counter++;

          getDivisionNodes.mockResolvedValue({
            division: 'test',
            active_count: nodes.filter(n => n.active).length,
            inactive_count: nodes.filter(n => !n.active).length,
            total_count: nodes.length,
            nodes,
          });

          render(
            <DivisionNodePanel division="test" onClose={() => {}} />
          );

          await waitFor(() => {
            if (nodes.length === 0) {
              expect(
                screen.getByText('No sensors assigned to this division')
              ).toBeTruthy();
            } else {
              // Each node renders its name — count matching name elements
              const renderedNames = nodes.map(n => screen.getByText(n.name));
              expect(renderedNames.length).toBe(nodes.length);
            }
          });

          cleanup();
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);
});

// Feature: division-node-panel, Property 5: Live reading fields are displayed
// Validates: Requirements 3.2, 3.3, 3.4

describe('Property 5: Live reading fields are displayed', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders water_level, rain status, and timestamp from latest_reading', async () => {
    // **Validates: Requirements 3.2, 3.3, 3.4**
    const nodeArb = fc.record({
      id: fc.string({ minLength: 1, maxLength: 10 }),
      name: fc.string({ minLength: 1, maxLength: 20 }),
      active: fc.boolean(),
      lat: fc.float({ min: -90, max: 90, noNaN: true }),
      lng: fc.float({ min: -180, max: 180, noNaN: true }),
      latest_reading: fc.record({
        water_level: fc.float({ min: 0, max: 500, noNaN: true }),
        rain: fc.boolean(),
        timestamp: fc.string({ minLength: 1, maxLength: 30 }).filter(s => s.trim() === s && s.length > 0),
      }),
    });

    let counter = 0;

    await fc.assert(
      fc.asyncProperty(
        nodeArb,
        async (rawNode) => {
          const node = { ...rawNode, id: `node-p5-${counter}`, name: `NodeP5-${counter}` };
          counter++;

          getDivisionNodes.mockResolvedValue({
            division: 'test-division',
            active_count: node.active ? 1 : 0,
            inactive_count: node.active ? 0 : 1,
            total_count: 1,
            nodes: [node],
          });

          render(
            <DivisionNodePanel division="test-division" onClose={() => {}} />
          );

          const { water_level, rain, timestamp } = node.latest_reading;

          await waitFor(() => {
            // water_level rendered as "💧 {water_level} cm"
            const waterMatches = screen.getAllByText(`💧 ${water_level} cm`);
            expect(waterMatches.length).toBeGreaterThan(0);

            // rain rendered as "🌧 Raining" or "🌧 No Rain"
            const rainText = rain ? '🌧 Raining' : '🌧 No Rain';
            const rainMatches = screen.getAllByText(rainText);
            expect(rainMatches.length).toBeGreaterThan(0);

            // timestamp rendered directly
            const tsMatches = screen.getAllByText(timestamp);
            expect(tsMatches.length).toBeGreaterThan(0);
          });

          cleanup();
        }
      ),
      { numRuns: 100 }
    );
  }, 60000);
});

// Feature: division-node-panel, Property 7: Error retains last good data
// Validates: Requirements 4.3

import { act } from 'react';

describe('Property 7: Error retains last good data', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows error banner and retains previously loaded nodes after a poll failure', async () => {
    // **Validates: Requirements 4.3**
    let counter = 0;

    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.string({ minLength: 1, maxLength: 8 }).filter(s => /^[a-zA-Z0-9]+$/.test(s)),
          { minLength: 1, maxLength: 3 }
        ).map(names => {
          const unique = [...new Set(names)];
          return unique.length > 0 ? unique : ['Node'];
        }),
        async (nodeNames) => {
          vi.useFakeTimers();
          const runId = counter++;
          const nodes = nodeNames.map((_, i) => ({
            id: `p7-${runId}-${i}`,
            name: `P7Node${runId}x${i}`,
            active: true,
            lat: 0,
            lng: 0,
            latest_reading: null,
          }));

          const successResponse = {
            division: 'test-div',
            active_count: 0,
            inactive_count: nodes.length,
            total_count: nodes.length,
            nodes,
          };

          // First call resolves successfully; subsequent calls reject
          getDivisionNodes
            .mockResolvedValueOnce(successResponse)
            .mockRejectedValue(new Error('Network error'));

          render(<DivisionNodePanel division="test-div" onClose={() => {}} />);

          // Flush the initial fetch — advance by 0ms to drain microtasks without
          // triggering the 8000ms interval
          await act(async () => {
            await vi.advanceTimersByTimeAsync(0);
          });

          // Nodes should be visible after initial load
          expect(screen.getByText(nodes[0].name)).toBeTruthy();

          // Advance fake clock to trigger the 8000ms interval
          await act(async () => {
            await vi.advanceTimersByTimeAsync(8001);
          });

          // Error banner must appear
          expect(screen.getByText(/Network error/i)).toBeTruthy();

          // All previously loaded node names must still be visible
          for (const node of nodes) {
            expect(screen.getByText(node.name)).toBeTruthy();
          }

          cleanup();
          vi.useRealTimers();
        }
      ),
      { numRuns: 50 }
    );
  }, 300000);
});

// Feature: division-node-panel, Property 10: WardCard onClick receives ward name
// Validates: Requirements 7.2

import WardCard from '../components/WardCard';
import { fireEvent } from '@testing-library/react';

describe('Property 10: WardCard onClick receives ward name', () => {
  it('calls onClick with exactly the ward name string for any non-empty ward name', async () => {
    // **Validates: Requirements 7.2**
    await fc.assert(
      fc.asyncProperty(
        fc.string({ minLength: 1, maxLength: 50 }).filter(s => s.trim().length > 0),
        async (wardName) => {
          const onClickSpy = vi.fn();

          const { container } = render(
            <WardCard ward={wardName} score={75} onClick={onClickSpy} />
          );

          fireEvent.click(container.firstChild);

          expect(onClickSpy).toHaveBeenCalledTimes(1);
          expect(onClickSpy).toHaveBeenCalledWith(wardName);

          cleanup();
        }
      ),
      { numRuns: 100 }
    );
  });
});

// Feature: division-node-panel, Property 2: Panel close is a round trip
// Validates: Requirements 1.3

import { useState } from 'react';
import { fireEvent as fireEventRoundTrip } from '@testing-library/react';

describe('Property 2: Panel close is a round trip', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('opening then closing the panel removes it from the DOM for any division name', async () => {
    // **Validates: Requirements 1.3**

    function Wrapper({ initialDivision }) {
      const [selectedDivision, setSelectedDivision] = useState(initialDivision);
      return selectedDivision ? (
        <DivisionNodePanel
          division={selectedDivision}
          onClose={() => setSelectedDivision(null)}
        />
      ) : null;
    }

    await fc.assert(
      fc.asyncProperty(
        fc.string({ minLength: 1, maxLength: 30 }).filter(s => s.trim().length > 0),
        async (divisionName) => {
          getDivisionNodes.mockResolvedValue({
            division: divisionName,
            active_count: 0,
            inactive_count: 0,
            total_count: 0,
            nodes: [],
          });

          render(<Wrapper initialDivision={divisionName} />);

          // Panel should be open — heading is visible
          await waitFor(() => {
            const headings = screen.getAllByRole('heading');
            const found = headings.some(h => h.textContent === divisionName);
            expect(found).toBe(true);
          });

          // Click the close button
          const closeBtn = screen.getByRole('button', { name: 'Close panel' });
          fireEventRoundTrip.click(closeBtn);

          // Panel should be gone — heading no longer in DOM
          await waitFor(() => {
            const headings = screen.queryAllByRole('heading');
            const found = headings.some(h => h.textContent === divisionName);
            expect(found).toBe(false);
          });

          cleanup();
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);
});

// Feature: division-node-panel, Property 6: Active/inactive visual distinction
// Validates: Requirements 3.6

describe('Property 6: Active/inactive visual distinction', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('active and inactive status dots have different background colors for any pair of nodes', async () => {
    // **Validates: Requirements 3.6**
    let counter = 0;

    await fc.assert(
      fc.asyncProperty(
        fc.string({ minLength: 1, maxLength: 20 }).filter(s => s.trim().length > 0),
        fc.string({ minLength: 1, maxLength: 20 }).filter(s => s.trim().length > 0),
        async (nameA, nameB) => {
          cleanup();
          const runId = counter++;
          const activeNode = {
            id: `p6-active-${runId}`,
            name: `P6Active${runId}`,
            active: true,
            lat: 0,
            lng: 0,
            latest_reading: null,
          };
          const inactiveNode = {
            id: `p6-inactive-${runId}`,
            name: `P6Inactive${runId}`,
            active: false,
            lat: 0,
            lng: 0,
            latest_reading: null,
          };

          getDivisionNodes.mockResolvedValue({
            division: 'test-division',
            active_count: 1,
            inactive_count: 1,
            total_count: 2,
            nodes: [activeNode, inactiveNode],
          });

          render(<DivisionNodePanel division="test-division" onClose={() => {}} />);

          await waitFor(() => {
            const activeDots = screen.getAllByTitle('Active');
            const inactiveDots = screen.getAllByTitle('Inactive');

            // Use the last rendered instance (most recent render)
            const activeDot = activeDots[activeDots.length - 1];
            const inactiveDot = inactiveDots[inactiveDots.length - 1];

            const activeColor = activeDot.style.background || activeDot.style.backgroundColor;
            const inactiveColor = inactiveDot.style.background || inactiveDot.style.backgroundColor;

            // Colors must be non-empty
            expect(activeColor).toBeTruthy();
            expect(inactiveColor).toBeTruthy();

            // Active dot must be green (#22c55e) or yellow (#f1c40f) — both are
            // distinct from the inactive gray. Green = active with reading,
            // yellow = active but waiting for first reading.
            const activeIsDistinct =
              activeColor === '#22c55e' ||
              activeColor === 'rgb(34, 197, 94)' ||
              activeColor.includes('34, 197, 94') ||
              activeColor === '#f1c40f' ||
              activeColor === 'rgb(241, 196, 15)' ||
              activeColor.includes('241, 196, 15');
            expect(activeIsDistinct).toBe(true);

            // Inactive dot must be gray (#9ca3af = rgb(156, 163, 175))
            const inactiveIsGray =
              inactiveColor === '#9ca3af' ||
              inactiveColor === 'rgb(156, 163, 175)' ||
              inactiveColor.includes('156, 163, 175');
            expect(inactiveIsGray).toBe(true);

            // The two dots must have different colors
            expect(activeColor).not.toBe(inactiveColor);
          });

          cleanup();
        }
      ),
      { numRuns: 100 }
    );
  }, 60000);
});
