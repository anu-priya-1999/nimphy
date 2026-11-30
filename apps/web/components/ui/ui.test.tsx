import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectNoAxeViolations } from '../test-utils/axe';
import {
  Badge,
  Button,
  Callout,
  Dialog,
  Field,
  MoneyInput,
  PercentInput,
  Select,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from './index';

afterEach(() => {
  cleanup();
});

describe('UI Primitives', () => {
  describe('Button', () => {
    it('defaults to type="button" and handles clicks', () => {
      const onClick = vi.fn();
      render(<Button onClick={onClick}>Save</Button>);
      const button = screen.getByRole('button', { name: 'Save' });
      expect(button.getAttribute('type')).toBe('button');
      fireEvent.click(button);
      expect(onClick).toHaveBeenCalledTimes(1);
    });

    it('disables interaction when disabled or loading', () => {
      const onClick = vi.fn();
      const { rerender } = render(
        <Button disabled onClick={onClick}>
          Submit
        </Button>,
      );
      const disabledBtn = screen.getByRole('button', { name: 'Submit' });
      expect((disabledBtn as HTMLButtonElement).disabled).toBe(true);
      fireEvent.click(disabledBtn);
      expect(onClick).not.toHaveBeenCalled();

      rerender(
        <Button loading onClick={onClick}>
          Submit
        </Button>,
      );
      const loadingBtn = screen.getByRole('button', { name: 'Submit' });
      expect((loadingBtn as HTMLButtonElement).disabled).toBe(true);
      expect(loadingBtn.getAttribute('aria-busy')).toBe('true');
    });
  });

  describe('Field, MoneyInput, and PercentInput', () => {
    it('associates label, description, and error with MoneyInput', () => {
      render(
        <Field
          id="list-price"
          label="List price"
          description="Retail price before fees."
          error="List price is required."
          required
        >
          {(controlProps) => <MoneyInput currencyCode="USD" invalid {...controlProps} />}
        </Field>,
      );

      const input = screen.getByLabelText(/List price/);
      expect(input.getAttribute('type')).toBe('text');
      expect(input.getAttribute('inputmode')).toBe('decimal');
      expect(input.getAttribute('aria-invalid')).toBe('true');
      expect(input.getAttribute('aria-required')).toBe('true');
      expect(input.getAttribute('aria-describedby')).toBe(
        'list-price-description list-price-error',
      );
      expect(screen.getByText('USD')).toBeDefined();
      expect(screen.getByRole('alert').textContent).toBe('List price is required.');
    });

    it('renders PercentInput with % adornment and disabled state', () => {
      render(
        <Field id="royalty-rate" label="Royalty rate">
          {(controlProps) => <PercentInput disabled {...controlProps} />}
        </Field>,
      );
      const input = screen.getByLabelText('Royalty rate') as HTMLInputElement;
      expect(input.disabled).toBe(true);
      expect(input.getAttribute('inputmode')).toBe('decimal');
      expect(screen.getByText('%')).toBeDefined();
    });
  });

  describe('Select', () => {
    it('associates label, description, error, and supports selection', () => {
      const onChange = vi.fn();
      render(
        <Select
          id="book-format"
          label="Book format"
          description="Choose a publishing format."
          error="Format is required."
          placeholder="Select format"
          defaultValue=""
          onChange={onChange}
          options={[
            { value: 'ebook', label: 'Ebook' },
            { value: 'paperback', label: 'Paperback' },
          ]}
        />,
      );

      const select = screen.getByLabelText('Book format') as HTMLSelectElement;
      expect(select.getAttribute('aria-invalid')).toBe('true');
      expect(select.getAttribute('aria-describedby')).toBe(
        'book-format-description book-format-error',
      );
      fireEvent.change(select, { target: { value: 'paperback' } });
      expect(onChange).toHaveBeenCalledTimes(1);
    });
  });

  describe('Table', () => {
    it('renders semantic table elements with scoped headers', () => {
      render(
        <Table>
          <TableCaption>Scenario summary</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>Scenario</TableHead>
              <TableHead>Units</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableHead scope="row">Base</TableHead>
              <TableCell>500</TableCell>
            </TableRow>
          </TableBody>
        </Table>,
      );

      expect(screen.getByRole('table')).toBeDefined();
      expect(screen.getByText('Scenario').getAttribute('scope')).toBe('col');
      expect(screen.getByText('Base').getAttribute('scope')).toBe('row');
    });
  });

  describe('Badge and Callout', () => {
    it('renders Badge variants and Callout semantic roles', () => {
      render(
        <div>
          <Badge variant="info">Draft</Badge>
          <Callout variant="info" title="Heads up">
            Informational note.
          </Callout>
          <Callout variant="warning" title="Careful">
            Warning status.
          </Callout>
          <Callout variant="danger" title="Failed">
            Error alert.
          </Callout>
        </div>,
      );

      expect(screen.getByText('Draft')).toBeDefined();
      expect(screen.getByRole('note').textContent).toContain('Informational note.');
      expect(screen.getByRole('status').textContent).toContain('Warning status.');
      expect(screen.getByRole('alert').textContent).toContain('Error alert.');
    });
  });

  describe('Dialog', () => {
    function DialogHarness() {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <Button onClick={() => setOpen(true)}>Open dialog</Button>
          <Dialog
            open={open}
            onClose={() => setOpen(false)}
            title="Confirm action"
            description="Review details before continuing."
          >
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => setOpen(false)}>Confirm</Button>
          </Dialog>
        </div>
      );
    }

    it('supports opening, Escape dismissal, focus management, and focus restoration', () => {
      render(<DialogHarness />);
      const trigger = screen.getByRole('button', { name: 'Open dialog' });
      trigger.focus();
      expect(document.activeElement).toBe(trigger);

      fireEvent.click(trigger);
      const dialog = screen.getByRole('dialog', { name: 'Confirm action' });
      expect(dialog.getAttribute('aria-modal')).toBe('true');

      // Focus moves into the dialog on open
      expect(dialog.contains(document.activeElement)).toBe(true);

      // Tabbing wraps inside dialog
      const closeBtn = screen.getByRole('button', { name: 'Close dialog' });
      const confirmBtn = screen.getByRole('button', { name: 'Confirm' });
      confirmBtn.focus();
      fireEvent.keyDown(document, { key: 'Tab' });
      expect(document.activeElement).toBe(closeBtn);

      fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
      expect(document.activeElement).toBe(confirmBtn);

      // Escape closes dialog and restores focus to trigger
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(document.activeElement).toBe(trigger);
    });

    it('skips CSS-hidden, visibility-hidden, hidden-attribute, aria-hidden, and hidden-input elements in focus trap', () => {
      render(
        <Dialog open onClose={vi.fn()} title="Hidden elements test">
          <input type="hidden" value="secret" />
          <button type="button" style={{ display: 'none' }}>
            Display none
          </button>
          <div style={{ display: 'none' }}>
            <button type="button">Ancestor display none</button>
          </div>
          <button type="button" style={{ visibility: 'hidden' }}>
            Visibility hidden
          </button>
          <button type="button" hidden>
            Hidden attr
          </button>
          <div aria-hidden="true">
            <button type="button">Aria hidden child</button>
          </div>
          <Button>Visible action</Button>
        </Dialog>,
      );

      const closeBtn = screen.getByRole('button', { name: 'Close dialog' });
      const visibleAction = screen.getByRole('button', { name: 'Visible action' });

      expect(document.activeElement).toBe(closeBtn);
      fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
      expect(document.activeElement).toBe(visibleAction);

      fireEvent.keyDown(document, { key: 'Tab' });
      expect(document.activeElement).toBe(closeBtn);
    });

    it('supports backdrop dismissal when enabled and respects closeOnBackdropClick=false', () => {
      const onClose = vi.fn();
      const { rerender } = render(
        <Dialog open onClose={onClose} title="Backdrop test">
          <Button>Inside</Button>
        </Dialog>,
      );

      const dialog = screen.getByRole('dialog', { name: 'Backdrop test' });
      const backdrop = dialog.parentElement as HTMLElement;

      // Clicking inside dialog panel does not dismiss
      fireEvent.click(dialog);
      expect(onClose).not.toHaveBeenCalled();

      // Clicking backdrop dismisses
      fireEvent.click(backdrop);
      expect(onClose).toHaveBeenCalledTimes(1);

      // When closeOnBackdropClick=false, clicking backdrop does not dismiss
      rerender(
        <Dialog open onClose={onClose} closeOnBackdropClick={false} title="Backdrop test">
          <Button>Inside</Button>
        </Dialog>,
      );
      fireEvent.click(backdrop);
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('prevents keyboard focus from escaping the dialog and preserves ARIA semantics', () => {
      render(
        <div>
          <Button>Outside button</Button>
          <Dialog open onClose={vi.fn()} title="ARIA dialog">
            <Button>Inside action</Button>
          </Dialog>
        </div>,
      );

      const dialog = screen.getByRole('dialog', { name: 'ARIA dialog' });
      expect(dialog.getAttribute('aria-modal')).toBe('true');
      expect(dialog.getAttribute('aria-describedby')).toBeNull();
      const labelledBy = dialog.getAttribute('aria-labelledby');
      expect(labelledBy).toBeTruthy();
      expect(document.getElementById(labelledBy!)?.textContent).toBe('ARIA dialog');

      // Attempting to focus outside is pulled back inside the dialog
      const outsideBtn = screen.getByRole('button', { name: 'Outside button' });
      outsideBtn.focus();
      expect(dialog.contains(document.activeElement)).toBe(true);

      // Shift+Tab from the dialog panel itself wraps to last focusable element inside
      dialog.focus();
      fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Inside action' }));
    });
  });

  it('passes automated axe accessibility checks for composed UI primitives', async () => {
    const { container } = render(
      <div>
        <Field id="axe-price" label="List price" description="Enter decimal price.">
          {(props) => <MoneyInput currencyCode="USD" {...props} />}
        </Field>
        <Select
          id="axe-format"
          label="Format"
          defaultValue="ebook"
          options={[{ value: 'ebook', label: 'Ebook' }]}
        />
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Metric</TableHead>
              <TableHead>Value</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell>Royalty</TableCell>
              <TableCell>70%</TableCell>
            </TableRow>
          </TableBody>
        </Table>
        <Callout variant="info" title="Note">
          Sample callout.
        </Callout>
      </div>,
    );

    await expectNoAxeViolations(container);
  });
});
