#!/usr/bin/env python3
"""The accounts, the member and the counts of a test site, through the site's own Management API.

Usage:
  umbraco-site.py accounts <site address> < password     make (or put back) the accounts of the back office, the
                                                          member group and the member below
  umbraco-site.py cancel <site address> < password       delete them again (the installer's account stays; an account
                                                          that has logged in is disabled: the site keeps it)
  umbraco-site.py counts <site address> < password       what the site holds, one line each (a run of the suite must
                                                          leave it as it found it)
  umbraco-site.py tidy <site address> < password         remove what a stopped run may leave: the documents and the
                                                          media named "Webship ...", the members "webship-..."

A third argument, the site's public address, lets the script talk to the site on its own port from inside its container
(umbraco-site.py counts http://127.0.0.1:5000 https://site.ddev.site): the requests say they came through the public
address over HTTPS (the forwarded headers the site reads), and the session cookie, marked Secure, is kept anyway.

The password, read on standard input, is the one of every account here; the installer's account (administrator) signs
in with it to make the others. It is never put on a command line or in a file.

The back office keeps its session in a cookie: POST /umbraco/management/api/v1/security/back-office/login signs in, and
every later request carries the cookie (the way the platform's own acceptance tests sign in).

The accounts (each signs in with its email address):
  administrator@example.com  the group Administrators  (made by the unattended install; its groups are checked here)
  editor@example.com         the group Editors         (creates, updates and publishes content)
  writer@example.com         the group Writers         (creates and updates content, but does not publish it)
The member (the site's front-end account, in the member type Member) and its group:
  member@example.com         in the member group Subscribers

No address but the site's, no account anywhere else. Only the Python standard library.
"""
import http.cookiejar
import json
import ssl
import sys
import urllib.error
import urllib.request

API = '/umbraco/management/api/v1'

USERS = [
    {'name': 'Administrator', 'email': 'administrator@example.com', 'group': 'Administrators'},
    {'name': 'Editor', 'email': 'editor@example.com', 'group': 'Editors'},
    {'name': 'Writer', 'email': 'writer@example.com', 'group': 'Writers'},
]
MEMBER_GROUP = 'Subscribers'
MEMBER = {'name': 'Member', 'email': 'member@example.com', 'type': 'Member'}


class KeepSecure(http.cookiejar.DefaultCookiePolicy):
    """Send a Secure cookie over the plain HTTP of the site's own port too (the site is behind the public HTTPS)."""

    def return_ok_secure(self, cookie, request):
        return True


class Site:
    def __init__(self, base, public=None):
        self.base = base.rstrip('/')
        self.public = (public or base).rstrip('/')
        self.forwarded = {}
        if public:
            host = self.public.split('://', 1)[-1]
            self.forwarded = {'X-Forwarded-Proto': 'https', 'X-Forwarded-Host': host, 'Host': host}
        context = ssl.create_default_context()
        context.check_hostname = False
        context.verify_mode = ssl.CERT_NONE
        self.jar = http.cookiejar.CookieJar(policy=KeepSecure() if public else None)
        self.opener = urllib.request.build_opener(
            urllib.request.HTTPSHandler(context=context),
            urllib.request.HTTPCookieProcessor(self.jar),
        )

    def call(self, method, path, body=None, ok=(200, 201, 204)):
        data = None if body is None else json.dumps(body).encode()
        request = urllib.request.Request(self.base + API + path, data=data, method=method, headers=dict({
            'Content-Type': 'application/json',
            'Accept': 'application/json',
            'Origin': self.public,
            'Referer': self.public + '/umbraco',
        }, **self.forwarded))
        try:
            with self.opener.open(request, timeout=60) as response:
                status, text, location = response.status, response.read().decode(), response.headers.get('Location', '')
        except urllib.error.HTTPError as e:
            status, text, location = e.code, e.read().decode(errors='replace'), ''
        if status not in ok:
            raise SystemExit('%s %s answered %s: %s' % (method, path, status, text[:400]))
        return json.loads(text) if text.strip().startswith(('{', '[')) else {'location': location}

    def login(self, email, password):
        self.call('POST', '/security/back-office/login', {'username': email, 'password': password})

    def items(self, path):
        answer = self.call('GET', path)
        return answer.get('items', []) if isinstance(answer, dict) else answer

    def group_ids(self):
        return {g['name']: g['id'] for g in self.items('/user-group?skip=0&take=100')}

    def user_by_email(self, email):
        for user in self.items('/filter/user?skip=0&take=100&filter=' + urllib.request.quote(email)):
            if user.get('email', '').lower() == email.lower():
                return user
        return None


def new_id(answer):
    return answer.get('location', '').rstrip('/').rsplit('/', 1)[-1]


def accounts(site, password):
    groups = site.group_ids()
    for spec in USERS:
        if spec['group'] not in groups:
            raise SystemExit('The site has no user group %s.' % spec['group'])
        user = site.user_by_email(spec['email'])
        if user is None:
            answer = site.call('POST', '/user', {
                'email': spec['email'], 'userName': spec['email'], 'name': spec['name'],
                'userGroupIds': [{'id': groups[spec['group']]}], 'kind': 'Default',
            })
            user = {'id': new_id(answer)}
            state = 'made'
        else:
            state = 'there already'
        user = site.call('GET', '/user/%s' % user['id'])
        wanted = [{'id': groups[spec['group']]}]
        if [g['id'] for g in user.get('userGroupIds', [])] != [groups[spec['group']]]:
            site.call('POST', '/user/set-user-groups', {'userIds': [{'id': user['id']}], 'userGroupIds': wanted})
        if spec['email'] != USERS[0]['email']:
            site.call('POST', '/user/%s/change-password' % user['id'], {'newPassword': password})
            if user.get('state') == 'LockedOut':
                site.call('POST', '/user/unlock', {'userIds': [{'id': user['id']}]})
            if user.get('state') == 'Disabled':
                site.call('POST', '/user/enable', {'userIds': [{'id': user['id']}]})
        print('  %-26s %-15s %s' % (spec['email'], spec['group'], state))

    group = next((g for g in site.items('/tree/member-group/root?skip=0&take=100') if g['name'] == MEMBER_GROUP), None)
    if group is None:
        group = {'id': new_id(site.call('POST', '/member-group', {'name': MEMBER_GROUP}))}
        print('  member group %s made' % MEMBER_GROUP)
    member_type = next((t for t in site.items('/tree/member-type/root?skip=0&take=100') if t['name'] == MEMBER['type']), None)
    if member_type is None:
        raise SystemExit('The site has no member type %s.' % MEMBER['type'])
    existing = next((m for m in site.items('/filter/member?skip=0&take=100&filter=' + urllib.request.quote(MEMBER['email']))
                     if m.get('email', '').lower() == MEMBER['email']), None)
    if existing:
        site.call('DELETE', '/member/%s' % existing['id'])
    site.call('POST', '/member', {
        'values': [], 'variants': [{'culture': None, 'segment': None, 'name': MEMBER['name']}],
        'email': MEMBER['email'], 'username': MEMBER['email'], 'password': password,
        'memberType': {'id': member_type['id']}, 'groups': [group['id']], 'isApproved': True,
    })
    print('  %-26s %-15s %s' % (MEMBER['email'], MEMBER_GROUP, 'made again' if existing else 'made'))


def cancel(site):
    for spec in USERS[1:]:
        user = site.user_by_email(spec['email'])
        if user:
            # A user who has logged in stays in the site's history: the site refuses to delete it, and it is disabled.
            answer = site.call('DELETE', '/user/%s' % user['id'], ok=(200, 204, 400))
            if answer.get('operationStatus') == 'CannotDeleteUserWithLoginHistory':
                site.call('POST', '/user/disable', {'userIds': [{'id': user['id']}]})
                print('  %s disabled (it has logged in, so the site keeps it for its history)' % spec['email'])
            elif answer.get('status') == 400:
                raise SystemExit('DELETE /user/%s answered 400: %s' % (user['id'], answer.get('detail', '')))
            else:
                print('  %s deleted' % spec['email'])
    existing = next((m for m in site.items('/filter/member?skip=0&take=100&filter=' + urllib.request.quote(MEMBER['email']))
                     if m.get('email', '').lower() == MEMBER['email']), None)
    if existing:
        site.call('DELETE', '/member/%s' % existing['id'])
        print('  %s deleted' % MEMBER['email'])


def tidy(site):
    """What a stopped run may leave: the documents and the media named "Webship ...", and the members whose address
    starts with "webship-" (the names the pack's features give what they make)."""
    def walk(kind):
        found, todo = [], [('/tree/%s/root?skip=0&take=1000' % kind)]
        while todo:
            for item in site.items(todo.pop()):
                name = (item.get('variants') or [{}])[0].get('name', '')
                if name.startswith('Webship '):
                    found.append((item['id'], name))
                elif item.get('hasChildren'):
                    todo.append('/tree/%s/children?parentId=%s&skip=0&take=1000' % (kind, item['id']))
        return found

    for kind in ('document', 'media'):
        for item_id, name in walk(kind):
            site.call('PUT', '/%s/%s/move-to-recycle-bin' % (kind, item_id))
            print('  %s "%s" moved to the recycle bin' % (kind, name))
        for item in site.items('/recycle-bin/%s/root?skip=0&take=1000' % kind):
            name = (item.get('variants') or [{}])[0].get('name', '')
            if name.startswith('Webship '):
                site.call('DELETE', '/recycle-bin/%s/%s' % (kind, item['id']))
                print('  %s "%s" deleted' % (kind, name))
    for member in site.items('/filter/member?skip=0&take=100&filter=webship-'):
        if member.get('email', '').lower().startswith('webship-'):
            site.call('DELETE', '/member/%s' % member['id'])
            print('  member %s deleted' % member['email'])


def counts(site):
    def total(path):
        answer = site.call('GET', path)
        return answer.get('total', len(answer.get('items', []))) if isinstance(answer, dict) else len(answer)

    def tree(kind):
        seen, todo = 0, [('/tree/%s/root?skip=0&take=1000' % kind)]
        while todo:
            for item in site.items(todo.pop()):
                seen += 1
                if item.get('hasChildren'):
                    todo.append('/tree/%s/children?parentId=%s&skip=0&take=1000' % (kind, item['id']))
        return seen

    print('documents %d' % tree('document'))
    print('documents in the recycle bin %d' % total('/recycle-bin/document/root?skip=0&take=1'))
    print('media %d' % tree('media'))
    print('media in the recycle bin %d' % total('/recycle-bin/media/root?skip=0&take=1'))
    print('document types %d' % tree('document-type'))
    print('members %d' % total('/filter/member?skip=0&take=1'))
    print('member groups %d' % total('/tree/member-group/root?skip=0&take=1'))
    print('users %d' % total('/user?skip=0&take=1'))
    print('user groups %d' % total('/user-group?skip=0&take=1'))


def main():
    if len(sys.argv) not in (3, 4) or sys.argv[1] not in ('accounts', 'cancel', 'counts', 'tidy'):
        raise SystemExit(__doc__)
    password = sys.stdin.readline().rstrip('\n')
    if not password:
        raise SystemExit('No password on standard input.')
    site = Site(sys.argv[2], sys.argv[3] if len(sys.argv) == 4 else None)
    site.login(USERS[0]['email'], password)
    {'accounts': lambda: accounts(site, password), 'cancel': lambda: cancel(site), 'counts': lambda: counts(site),
     'tidy': lambda: tidy(site)}[sys.argv[1]]()


if __name__ == '__main__':
    main()
