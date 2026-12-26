import {Actor} from './base.js';

class Button extends Actor {
    constructor(props) {
        super(props);
        this.checked = props?.checked ?? false;
    }
}

export default {
    Label: class Label extends Actor {},
    Button,
    Entry: class Entry extends Actor {
        constructor(props) {
            super(props);
            this.text = props?.text ?? '';
        }
    },
    BoxLayout: class BoxLayout extends Actor {},
    ScrollView: class ScrollView extends Actor {},
    Widget: class Widget extends Actor {},
    PolicyType: {NEVER: 0, AUTOMATIC: 1},
};
