import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '../../src/App';
import { APP_VERSION } from '../../src/config/version';

describe('application boot integration', () => {
  it('renders application title, synced version, and interactive control', async () => {
    const user = userEvent.setup();
    render(<App />);

    expect(screen.getByRole('heading', { name: /github issue tracker/i })).toBeInTheDocument();
    expect(screen.getByTestId('app-version')).toHaveTextContent(`v${APP_VERSION}`);

    const button = screen.getByTestId('smoke-action-button');
    expect(button).toHaveTextContent('Interactive check: 0');
    await user.click(button);
    expect(button).toHaveTextContent('Interactive check: 1');
  });
});
