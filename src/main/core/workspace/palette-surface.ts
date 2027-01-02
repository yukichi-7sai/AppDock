import { View, type Rectangle, type WebContentsView } from 'electron';
import { createLocalView } from '../../platform/electron/local-view';

/** Keep the palette's CSS viewport window-wide while exposing the actual ribbon to native input. */
export class PaletteSurface {
  private readonly clip = new View();
  private backdrop?: WebContentsView;
  private card?: Rectangle;
  private shadow?: Rectangle;

  constructor(
    private view: WebContentsView,
    private parent: View,
    private assets: { folder: string; preload: string },
    private dismiss: () => void,
    private failed: () => void,
  ) {
    this.clip.addChildView(view);
    this.clip.setVisible(false);
  }

  measure(card: Rectangle) {
    this.card = card;
  }

  layout(page: Rectangle, width: number, zoom: number) {
    const card = this.card;
    let clip = page;
    if (card) {
      const left = Math.max(0, Math.floor(card.x * zoom));
      const right = Math.min(width, Math.ceil((card.x + card.width) * zoom));
      const top = Math.min(page.height - 1, Math.floor(card.y * zoom));
      const bottom = Math.min(page.height, Math.ceil((card.y + card.height) * zoom));
      if (right > left && bottom > top && (left < page.x || right > page.x + page.width)) {
        clip = { x: left, y: page.y + top, width: right - left, height: bottom - top };
      }
    }
    if (clip !== page && card && page.width > 0) {
      const backdrop = this.getBackdrop();
      const shadow = { ...card, x: card.x - page.x / zoom };
      backdrop.setBounds(page);
      backdrop.webContents.setZoomFactor(zoom);
      if (
        !this.shadow ||
        shadow.x !== this.shadow.x ||
        shadow.y !== this.shadow.y ||
        shadow.width !== this.shadow.width ||
        shadow.height !== this.shadow.height
      ) {
        this.shadow = shadow;
        this.sendShadow();
      }
      if (this.parent.children.at(-2) !== backdrop) this.parent.addChildView(backdrop);
      backdrop.setVisible(true);
    } else {
      this.backdrop?.setVisible(false);
    }
    this.clip.setBounds(clip);
    this.view.setBounds({ x: -clip.x, y: page.y - clip.y, width, height: page.height });
    if (this.parent.children.at(-1) !== this.clip) this.parent.addChildView(this.clip);
    this.clip.setVisible(true);
  }

  hide() {
    this.clip.setVisible(false);
    this.backdrop?.setVisible(false);
  }

  suspend() {
    this.hide();
    this.card = undefined;
  }

  destroy(detach: boolean) {
    if (detach) this.parent.removeChildView(this.clip);
    if (this.backdrop) {
      if (detach) this.parent.removeChildView(this.backdrop);
      if (!this.backdrop.webContents.isDestroyed()) this.backdrop.webContents.close();
    }
  }

  private sendShadow() {
    if (this.shadow && this.backdrop && !this.backdrop.webContents.isDestroyed())
      this.backdrop.webContents.send('palette:shadow', this.shadow);
  }

  private getBackdrop() {
    if (this.backdrop) return this.backdrop;
    const { view, url } = createLocalView(
      this.assets.folder,
      'command-palette/backdrop.html',
      this.assets.preload,
    );
    this.backdrop = view;
    view.setBackgroundColor('#00000000');
    let pressed = false;
    view.webContents.on('before-mouse-event', (_event, mouse) => {
      if (mouse.type === 'mouseLeave') pressed = false;
      if (mouse.button !== 'left' || !view.getVisible()) return;
      if (mouse.type === 'mouseDown') pressed = true;
      if (mouse.type === 'mouseUp' && pressed) {
        pressed = false;
        this.dismiss();
      }
    });
    view.webContents.on('dom-ready', () => this.sendShadow());
    view.webContents.on('render-process-gone', this.failed);
    void view.webContents.loadURL(url).catch(this.failed);
    return view;
  }
}
