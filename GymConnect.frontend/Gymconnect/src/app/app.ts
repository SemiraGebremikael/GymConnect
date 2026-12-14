import { Component, afterNextRender, NgZone, OnDestroy } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HubConnection, HubConnectionBuilder, HttpTransportType } from '@microsoft/signalr';

interface Member {
  id: string;
  fullName: string;
}
interface Profile extends Member {
  gym: string;
  city: string;
}
interface Message {
  id: string;
  sender: Member;
  receiver: Member;
  content: string;
  createdAt: string;
}

@Component({
  selector: 'app-root',
  imports: [FormsModule, DatePipe],
  templateUrl: './app.html',
})
export class App implements OnDestroy {
  register = false;
  busy = false;
  sending = false;
  error = '';
  email = '';
  password = '';
  firstName = '';
  lastName = '';
  gym = { name: '', city: '', country: 'Sverige' };
  me?: Profile;
  members: Member[] = [];
  selected?: Member;
  unread = new Set<string>();
  query = '';
  draft = '';
  messages: Message[] = [];
  more = false;
  page = 1;
  loading = false;
  offline = false;
  private hub?: HubConnection;
  private token = '';
  private timer?: number;

  constructor(zone: NgZone) {
    afterNextRender(() => {
      this.token = sessionStorage.getItem('gymconnect') || '';
      if (this.token) zone.run(() => void this.open());
    });
  }

  private async api<T>(path: string, body?: object): Promise<T> {
    const token = this.token;
    const response = await fetch('/api/' + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (response.status === 401) {
      if (token && this.token === token) this.logout();
      throw Error(token ? 'Logga in igen.' : 'Fel e-postadress eller lösenord.');
    }
    if (!response.ok)
      throw Error(
        (await response.json().catch(() => null))?.message ||
          'Kunde inte slutföra åtgärden. Försök igen.',
      );
    return response.json();
  }

  async submit() {
    if (this.busy) return;
    this.busy = true;
    this.error = '';
    try {
      const data = { email: this.email.trim(), password: this.password };
      const result = await this.api<{ accessToken: string }>(
        'auth/' + (this.register ? 'register' : 'login'),
        this.register
          ? { ...data, firstName: this.firstName, lastName: this.lastName, gym: this.gym }
          : data,
      );
      this.password = '';
      this.token = result.accessToken;
      sessionStorage.setItem('gymconnect', this.token);
      await this.open();
    } catch (e) {
      this.fail(e);
    } finally {
      this.busy = false;
    }
  }

  private fail(e: unknown) {
    this.error =
      e instanceof Error && !(e instanceof TypeError)
        ? e.message
        : 'Ingen kontakt med servern. Försök igen.';
  }

  private async open() {
    const token = this.token;
    try {
      const profile = await this.api<Profile>('user/me');
      if (this.token !== token) return;
      this.me = profile;
      const hub = (this.hub = new HubConnectionBuilder()
        .withUrl('/hubs/chat', {
          accessTokenFactory: () => token,
          transport: HttpTransportType.LongPolling,
        })
        .withAutomaticReconnect()
        .build());
      hub.on('ReceiveMessage', (m: Message) => {
        if (this.token !== token) return;
        if (this.selected && [m.sender.id, m.receiver.id].includes(this.selected.id))
          this.merge([m], true);
        else if (m.sender.id !== profile.id) {
          this.unread.add(m.sender.id);
          void this.refresh();
        }
      });
      hub.onreconnecting(() => (this.offline = true));
      hub.onreconnected(() => {
        this.offline = false;
        void this.history();
      });
      hub.onclose(() => {
        if (this.hub === hub) this.offline = true;
      });
      this.timer = window.setInterval(() => {
        void this.refresh();
        if (this.offline) void this.history();
      }, 15000);
      await this.refresh();
      if (this.token === token) await hub.start().catch(() => (this.offline = true));
    } catch (e) {
      this.fail(e);
    }
  }

  async refresh() {
    const token = this.token;
    try {
      const list = await this.api<Member[]>('user/GetAllUsers');
      if (this.token === token) this.members = list;
    } catch (e) {
      this.fail(e);
    }
  }

  get filtered() {
    return this.members
      .filter((m) => m.fullName.toLowerCase().includes(this.query.toLowerCase().trim()))
      .sort((a, b) => Number(this.unread.has(b.id)) - Number(this.unread.has(a.id)));
  }
  initials(m: Member) {
    return m.fullName
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => s[0])
      .join('')
      .toUpperCase();
  }

  select(m?: Member) {
    this.selected = m;
    if (m) this.unread.delete(m.id);
    this.draft = this.error = '';
    this.messages = [];
    this.page = 1;
    this.more = this.sending = this.loading = false;
    void this.history();
  }

  async history(page = 1) {
    const peer = this.selected;
    if (!peer || this.loading) return;
    this.loading = true;
    try {
      const batch = await this.api<Message[]>(
        'message/GetConversation?otherUserId=' + peer.id + '&page=' + page,
      );
      if (this.selected !== peer) return;
      if (page >= this.page) {
        this.page = page;
        this.more = batch.length === 20;
      }
      this.merge(batch, page === 1);
    } catch (e) {
      this.fail(e);
    } finally {
      if (this.selected === peer) this.loading = false;
    }
  }
  private merge(batch: Message[], scroll: boolean) {
    const unique = new Map(this.messages.map((m) => [m.id, m]));
    const count = unique.size;
    for (const m of batch) unique.set(m.id, m);
    this.messages = [...unique.values()].sort(
      (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt),
    );
    if (scroll && unique.size > count)
      setTimeout(() => document.getElementById('bottom')?.scrollIntoView({ block: 'nearest' }));
  }
  async send() {
    const peer = this.selected,
      content = this.draft.trim();
    if (!peer || !content || this.sending) return;
    this.sending = true;
    this.error = '';
    try {
      const m = await this.api<Message>('message/SendMessage', { receiverId: peer.id, content });
      if (peer === this.selected) {
        this.merge([m], true);
        this.draft = '';
      }
    } catch (e) {
      this.fail(e);
    } finally {
      if (peer === this.selected) this.sending = false;
    }
  }
  logout() {
    this.token = '';
    sessionStorage.removeItem('gymconnect');
    this.ngOnDestroy();
    this.me = undefined;
    this.select();
    this.members = [];
    this.unread.clear();
    this.query = this.email = this.firstName = this.lastName = '';
    this.gym = { name: '', city: '', country: 'Sverige' };
    this.register = this.offline = false;
  }
  ngOnDestroy() {
    clearInterval(this.timer);
    void this.hub?.stop();
    this.hub = undefined;
  }
}
