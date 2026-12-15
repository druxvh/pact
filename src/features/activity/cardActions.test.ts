import { describe, expect, it } from 'vitest';
import { ACTION_WORD, actionName, cardActions, commentsName, isCardPress, isTextField, triggerName } from './cardActions';

describe('what a card offers', () => {
  it('a note: Reply (private) first, then Comment (public)', () => {
    expect(cardActions({ kind: 'note', own: false })).toEqual(['reply', 'comments']);
  });

  it('a live song has no comments to stay attached to: Reply only', () => {
    expect(cardActions({ kind: 'listening', own: false })).toEqual(['reply']);
  });

  it('your own things: nobody to reply to — your note keeps Comment, your song has nothing', () => {
    expect(cardActions({ kind: 'note', own: true })).toEqual(['comments']);
    expect(cardActions({ kind: 'listening', own: true })).toEqual([]);
  });

  it('the words are short, and every accessible name starts with the visible word', () => {
    expect(ACTION_WORD).toEqual({ reply: 'Reply', comments: 'Comment' });
    expect(actionName('reply', 'Maya’s note')).toBe('Reply privately to Maya’s note');
    expect(actionName('comments', 'Maya’s note')).toBe('Comment on Maya’s note');
    for (const a of ['reply', 'comments'] as const) expect(actionName(a, 'x').startsWith(ACTION_WORD[a])).toBe(true);
  });

  it('names the quiet comment count and the card’s hidden button', () => {
    expect(commentsName('Maya’s note', 0)).toBe('Comments on Maya’s note');
    expect(commentsName('Maya’s note', 3)).toBe('Comments on Maya’s note, 3');
    expect(triggerName('Maya’s song')).toBe('Actions for Maya’s song');
  });
});

describe('what counts as a press on the card', () => {
  const card = () => {
    const el = document.createElement('div');
    el.innerHTML =
      '<p id="text">words</p><a id="link" href="#x"><span id="in-link">song</span></a><button id="btn"><svg id="icon"></svg></button><textarea id="field"></textarea>';
    document.body.append(el);
    return el;
  };
  const at = (root: Element, id: string) => root.querySelector(`#${id}`);

  it('the card’s own text and background are a press on the card', () => {
    const el = card();
    expect(isCardPress(el, el)).toBe(true);
    expect(isCardPress(at(el, 'text'), el)).toBe(true);
    el.remove();
  });

  it('a link, a button (or what is inside one) and a field have their own job', () => {
    const el = card();
    for (const id of ['link', 'in-link', 'btn', 'icon', 'field']) expect(isCardPress(at(el, id), el), id).toBe(false);
    el.remove();
  });

  it('something interactive OUTSIDE the card does not make a press on the card a press on a control', () => {
    const outer = document.createElement('button');
    const el = document.createElement('div');
    outer.append(el);
    document.body.append(outer);
    expect(isCardPress(el, el)).toBe(true);
    outer.remove();
  });

  it('a null target is nothing', () => {
    expect(isCardPress(null, document.body)).toBe(false);
  });

  it('text fields are told apart from buttons, so typing never counts as arriving on the card', () => {
    const make = (html: string) => {
      const t = document.createElement('div');
      t.innerHTML = html;
      return t.firstElementChild as Element;
    };
    expect(isTextField(make('<input type="text">'))).toBe(true);
    expect(isTextField(make('<input>'))).toBe(true);
    expect(isTextField(make('<textarea></textarea>'))).toBe(true);
    expect(isTextField(make('<button></button>'))).toBe(false);
    expect(isTextField(make('<input type="checkbox">'))).toBe(false);
    expect(isTextField(null)).toBe(false);
  });
});
