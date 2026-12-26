// Minimal stand-ins for St/Clutter/Pango/shell modules, enough to run widgetkitUi.js without a compositor.
// They record what the code builds so a test can find a control and "click" it. Not a model of the real toolkit:
// it catches typos, wrong control flow and bad store calls, not layout or API-signature mistakes.
export class Text {
    constructor() {
        this.handlers = {};
        this.max_length = 0;
    }

    connect(sig, fn) {
        (this.handlers[sig] ??= []).push(fn);
        return 1;
    }

    emit(sig) {
        for (const fn of this.handlers[sig] ?? [])
            fn(this);
    }
}

export class Actor {
    constructor(props = {}) {
        Object.assign(this, props);
        this.children = [];
        this.handlers = {};
        this.clutter_text = new Text();
        this.visible = true;
    }

    add_child(c) {
        this.children.push(c);
        return c;
    }

    set_child(c) {
        this.child = c;
        this.children = [c];
    }

    connect(sig, fn) {
        (this.handlers[sig] ??= []).push(fn);
        return 1;
    }

    emit(sig, ...args) {
        for (const fn of this.handlers[sig] ?? [])
            fn(this, ...args);
    }

    destroy() {}

    // everything below this actor, depth first
    *walk() {
        yield this;
        for (const c of this.children)
            yield* c.walk?.() ?? [];
        if (this.child && !this.children.includes(this.child))
            yield* this.child.walk?.() ?? [];
    }
}

export const dialogs = [];
