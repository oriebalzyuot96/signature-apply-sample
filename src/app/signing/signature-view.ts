import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { SignatureValue } from './apply-logic';

/** Renders an adopted signature: an image for drawn / uploaded, styled text for typed. */
@Component({
  selector: 'app-signature-view',
  template: `
    @if (value(); as v) {
      @if (v.image) {
        <img class="sig-image" [src]="v.image" [alt]="alt()" />
      } @else if (v.text) {
        <span class="sig-text" [class]="'ink--' + (v.ink ?? 'black')" dir="auto">{{ v.text }}</span>
      }
    }
  `,
  styles: `
    :host {
      display: flex;
      align-items: center;
      justify-content: center;
      inline-size: 100%;
      block-size: 100%;
      min-block-size: 0;
    }
    .sig-image {
      max-inline-size: 100%;
      max-block-size: 100%;
      object-fit: contain;
    }
    .sig-text {
      font-family: var(--font-signature);
      font-size: var(--signature-size, var(--font-size-signature));
      color: var(--color-ink);
      line-height: 1.1;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-inline-size: 100%;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SignatureView {
  readonly value = input<SignatureValue | null>(null);
  readonly alt = input('');
}
