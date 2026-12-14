import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../core/models/terminal_models.dart';
import '../core/services/enrollment_service.dart';
import '../core/services/registration_service.dart';
import '../core/services/roster_service.dart';
import '../enrollment_screen.dart' show consentNotice;
import 'motion.dart';
import 'onboarding_widgets.dart';
import 'theme.dart';

/// Screen 09, route `/enrollment-home`. Picks who to enroll; no camera here.
class EnrollmentHomeScreen extends StatefulWidget {
  /// A fresh list from the server.
  final Future<Staff> Function() load;

  /// The saved list, shown when the server cannot be reached.
  final Staff? Function() cached;

  /// Server check of the admin PIN and this employee. True when already enrolled.
  final Future<bool> Function(StaffMember member, String adminPin) check;
  final bool preview;
  final void Function(StaffMember member) onSelected;
  final VoidCallback onDone;

  const EnrollmentHomeScreen({
    super.key,
    required this.load,
    required this.cached,
    required this.check,
    required this.preview,
    required this.onSelected,
    required this.onDone,
  });

  @override
  State<EnrollmentHomeScreen> createState() => _EnrollmentHomeScreenState();
}

class _EnrollmentHomeScreenState extends State<EnrollmentHomeScreen> {
  final _search = TextEditingController();
  final _searchFocus = FocusNode();
  final _scroll = ScrollController();
  Staff? _staff;
  RegistrationError? _error;
  EnrollStatus? _filter;
  bool _loading = true;
  bool _selecting = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _search.dispose();
    _searchFocus.dispose();
    _scroll.dispose();
    super.dispose();
  }

  /// Only a server answer makes the list current.
  bool get _current => !_loading && _error == null;

  Future<void> _load() async {
    setState(() {
      _loading = true;
    });
    try {
      final staff = await widget.load();
      if (mounted) {
        setState(() {
          _staff = staff;
          _error = null;
        });
      }
    } on RegistrationError catch (e) {
      _failed(e);
    } catch (_) {
      _failed(const RegistrationError(RegistrationFailure.server));
    }
    if (mounted) setState(() => _loading = false);
  }

  void _failed(RegistrationError error) {
    if (!mounted) return;
    setState(() {
      _error = error;
      // A refused device keeps no list on screen.
      _staff = error.kind == RegistrationFailure.rejected ? null : _staff ?? widget.cached();
    });
  }

  void _say(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(message)));
  }

  Future<void> _select(StaffMember member) async {
    if (_selecting) return;
    if (!_current) return _say('Current enrollment status cannot be confirmed. Retry when connected.');
    if (member.status == EnrollStatus.withdrawn) {
      return _say('Biometric consent is required before enrollment can continue.');
    }
    _selecting = true;
    ScaffoldMessenger.of(context).hideCurrentSnackBar();
    try {
      final adminPin = await showDialog<String>(context: context, builder: (_) => _PinDialog(member.name));
      if (adminPin == null || !mounted) return;
      final enrolled = await widget.check(member, adminPin);
      if (!mounted) return;
      if (enrolled && !await _confirmReenroll()) return;
      if (mounted) widget.onSelected(member);
    } on RosterException catch (e) {
      _say(switch (e.status) {
        0 => 'Could not reach the server.',
        400 || 404 => 'The server does not support this check yet.',
        401 => 'This device is no longer authorized to manage employee enrollment.',
        >= 500 => 'The server had a problem. Try again.',
        _ => e.message,
      });
    } catch (_) {
      _say('Something went wrong. Try again.');
    } finally {
      _selecting = false;
    }
  }

  Future<bool> _confirmReenroll() async =>
      await showDialog<bool>(
        context: context,
        builder: (context) => AlertDialog(
          title: const Text('This employee already has an active face enrollment.'),
          content: const Text('Enrolling again replaces the current face template.'),
          actions: [
            TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Cancel')),
            FilledButton(onPressed: () => Navigator.pop(context, true), child: const Text('Re-enroll')),
          ],
        ),
      ) ??
      false;

  void _startNew() {
    setState(() {
      _filter = EnrollStatus.pending;
      _search.clear();
    });
    if (_scroll.hasClients) _scroll.jumpTo(0);
    WidgetsBinding.instance.addPostFrameCallback((_) => _searchFocus.requestFocus());
  }

  List<StaffMember> _visible(Staff staff) {
    final query = _search.text.trim().toLowerCase();
    return [
      for (final m in staff.members)
        if ((_filter == null || m.status == _filter) &&
            (query.isEmpty || m.name.toLowerCase().contains(query) || m.code.toLowerCase().contains(query)))
          m,
    ];
  }

  @override
  Widget build(BuildContext context) {
    final staff = _staff;
    final visible = staff == null ? const <StaffMember>[] : _visible(staff);
    final head = _head(staff, visible);
    final tail = _tail(staff);
    return Scaffold(
      backgroundColor: FacePointColors.background,
      body: Column(
        children: [
          Container(
            width: double.infinity,
            padding: const EdgeInsets.only(bottom: 14),
            color: FacePointColors.navy,
            child: const SafeArea(bottom: false, child: OnboardingHeader()),
          ),
          Expanded(
            child: Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 560),
                // Lazy, so a large factory does not build every card at once.
                child: ListView.builder(
                  controller: _scroll,
                  padding: const EdgeInsets.all(16),
                  itemCount: head.length + visible.length + tail.length,
                  itemBuilder: (context, i) {
                    if (i < head.length) return head[i];
                    final row = i - head.length;
                    if (row >= visible.length) return tail[row - visible.length];
                    return _EmployeeCard(visible[row], onTap: () => _select(visible[row]));
                  },
                ),
              ),
            ),
          ),
        ],
      ),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
          child: FilledButton(onPressed: _current ? _startNew : null, child: const Text('Start New Enrollment')),
        ),
      ),
    );
  }

  List<Widget> _head(Staff? staff, List<StaffMember> visible) {
    int count(EnrollStatus? s) => staff!.members.where((m) => s == null || m.status == s).length;
    return [
      const Text(
        'Employee Enrollment',
        style: TextStyle(fontSize: 24, fontWeight: FontWeight.w800, color: FacePointColors.text),
      ),
      const SizedBox(height: 4),
      const Text(
        'Manage secure employee face enrollment at your factory.',
        style: TextStyle(color: FacePointColors.textMuted),
      ),
      const SizedBox(height: 12),
      if (widget.preview) const SetupNote('Preview sample: not real employees.', FacePointColors.warning),
      if (_loading) ...const [
        LinearProgressIndicator(),
        SizedBox(height: 8),
        Text('Loading employees…', textAlign: TextAlign.center),
        SizedBox(height: 8),
      ],
      if (_error != null) ...[
        const Icon(Icons.error_outline, size: 40, color: FacePointColors.error),
        const SizedBox(height: 8),
        const Text(
          'Unable to load employee enrollment information.',
          textAlign: TextAlign.center,
          style: TextStyle(fontWeight: FontWeight.w800),
        ),
        SetupNote('${_error!.title}. ${_error!.help}', FacePointColors.error),
        if (staff != null)
          const SetupNote(
            'Showing the saved list. Current enrollment status cannot be confirmed.',
            FacePointColors.warning,
          ),
        OutlinedButton(onPressed: _loading ? null : _load, child: const Text('Retry')),
        const SizedBox(height: 10),
      ],
      if (staff != null) ...[
        Entrance(
          child: SetupCard(
            icon: Icons.factory_outlined,
            title: staff.factory,
            children: [
              SetupRow('Device', staff.device),
              SetupRow('Mode', (staff.assigned ? DeviceMode.assignedDevice : DeviceMode.factoryKiosk).label),
              SetupRow('Device status', _current ? 'Authorized' : 'Not confirmed'),
            ],
          ),
        ),
        Entrance(
          index: 1,
          child: LayoutBuilder(
            builder: (context, box) => Wrap(
              spacing: 10,
              runSpacing: 10,
              children: [
                for (final (label, status) in [
                  ('Total', null),
                  ('Enrolled', EnrollStatus.enrolled),
                  ('Pending', EnrollStatus.pending),
                  if (count(EnrollStatus.withdrawn) > 0) ('Withdrawn', EnrollStatus.withdrawn),
                ])
                  SizedBox(
                    width: (box.maxWidth - 10) / 2,
                    child: _Stat(label, count(status), onTap: () => setState(() => _filter = status)),
                  ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 14),
        TextField(
          key: const Key('staff-search'),
          controller: _search,
          focusNode: _searchFocus,
          textInputAction: TextInputAction.search,
          decoration: InputDecoration(
            hintText: 'Search by employee name or employee ID',
            prefixIcon: const Icon(Icons.search),
            suffixIcon: _search.text.isEmpty
                ? null
                : IconButton(tooltip: 'Clear', icon: const Icon(Icons.close), onPressed: () => setState(_search.clear)),
            filled: true,
            fillColor: Colors.white,
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(16)),
          ),
          onChanged: (_) => setState(() {}),
        ),
        const SizedBox(height: 8),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(
            children: [
              for (final status in [null, ...EnrollStatus.values])
                if (status != EnrollStatus.withdrawn || count(status) > 0)
                  Padding(
                    padding: const EdgeInsets.only(right: 8),
                    child: ChoiceChip(
                      label: Text('${status?.label ?? 'All'} (${count(status)})'),
                      selected: _filter == status,
                      onSelected: (_) => setState(() => _filter = status),
                    ),
                  ),
            ],
          ),
        ),
        const SizedBox(height: 10),
        if (visible.isEmpty) ..._empty(staff),
      ],
    ];
  }

  List<Widget> _empty(Staff staff) {
    if (staff.members.isEmpty) {
      return const [SetupNote('No employees are available for this factory.', FacePointColors.textMuted)];
    }
    if (_search.text.isEmpty && _filter == EnrollStatus.pending && _current) {
      return const [SetupNote('All eligible employees have completed enrollment.', FacePointColors.success)];
    }
    return [
      const SetupNote('No employees match your search.', FacePointColors.textMuted),
      TextButton(
        onPressed: () => setState(() {
          _search.clear();
          _filter = null;
        }),
        child: const Text('Clear search'),
      ),
    ];
  }

  List<Widget> _tail(Staff? staff) => [
    if (staff != null)
      SetupCard(
        icon: Icons.privacy_tip_outlined,
        title: 'Before You Enroll',
        children: [
          for (final (i, step) in const [
            'Select the correct employee.',
            "Verify the employee's identity.",
            'Obtain and confirm the required biometric consent.',
            "Capture the employee's face in suitable lighting.",
            'Complete the verification process.',
          ].indexed)
            Text('${i + 1}. $step', style: const TextStyle(fontSize: 13, height: 1.5)),
          const SizedBox(height: 8),
          const SetupHint(
            'Face enrollment requires authorized access, employee consent and secure biometric processing.',
          ),
          TextButton(onPressed: _learnMore, child: const Text('Learn More')),
        ],
      ),
    TextButton(onPressed: widget.onDone, child: const Text('Go to kiosk')),
  ];

  void _learnMore() => showModalBottomSheet<void>(
    context: context,
    showDragHandle: true,
    builder: (context) => const SafeArea(
      child: SingleChildScrollView(
        padding: EdgeInsets.fromLTRB(24, 0, 24, 24),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text('Enrollment and privacy', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
            SizedBox(height: 10),
            Text('The employee is asked to agree to this:'),
            SizedBox(height: 6),
            Text(consentNotice, style: TextStyle(fontStyle: FontStyle.italic)),
            SizedBox(height: 10),
            Text(
              'Face templates are stored encrypted. Terminals of this site keep a protected copy so they '
              'can recognise people offline. The admin PIN is needed to add or remove a template.',
            ),
          ],
        ),
      ),
    ),
  );
}

class _Stat extends StatelessWidget {
  final String label;
  final int value;
  final VoidCallback onTap;
  const _Stat(this.label, this.value, {required this.onTap});

  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    label: '$label: $value',
    excludeSemantics: true,
    onTap: onTap,
    child: Card(
      margin: EdgeInsets.zero,
      color: Colors.white,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
      child: InkWell(
        borderRadius: BorderRadius.circular(18),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              TweenAnimationBuilder<int>(
                tween: IntTween(begin: 0, end: value),
                duration: reducedMotion(context) ? Duration.zero : const Duration(milliseconds: 400),
                builder: (context, n, _) => Text(
                  '$n',
                  style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w800, color: FacePointColors.blue),
                ),
              ),
              Text(label, style: const TextStyle(color: FacePointColors.textMuted, fontSize: 13)),
            ],
          ),
        ),
      ),
    ),
  );
}

class _EmployeeCard extends StatelessWidget {
  final StaffMember member;
  final VoidCallback onTap;
  const _EmployeeCard(this.member, {required this.onTap});

  @override
  Widget build(BuildContext context) {
    final (icon, color) = switch (member.status) {
      EnrollStatus.enrolled => (Icons.check_circle, FacePointColors.success),
      EnrollStatus.pending => (Icons.schedule, FacePointColors.warning),
      EnrollStatus.withdrawn => (Icons.block, FacePointColors.error),
    };
    final initials = member.name.trim().split(RegExp(r'\s+')).take(2).map((w) => w.isEmpty ? '' : w[0]).join();
    final at = member.enrolledAt?.toLocal();
    return PressScale(
      child: Card(
        margin: const EdgeInsets.only(bottom: 10),
        color: Colors.white,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
        child: ListTile(
          onTap: onTap,
          leading: CircleAvatar(
            backgroundColor: FacePointColors.background,
            foregroundColor: FacePointColors.blue,
            child: Text(initials.toUpperCase()),
          ),
          title: Text(member.name, style: const TextStyle(fontWeight: FontWeight.w700)),
          subtitle: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(member.code),
              Row(
                children: [
                  Icon(icon, size: 15, color: color),
                  const SizedBox(width: 4),
                  Flexible(
                    child: Text(
                      at == null || member.status != EnrollStatus.enrolled
                          ? member.status.label
                          : '${member.status.label} ${dateText(at)}',
                      style: const TextStyle(fontSize: 12.5),
                    ),
                  ),
                ],
              ),
            ],
          ),
          trailing: const Icon(Icons.chevron_right),
        ),
      ),
    );
  }
}

class _PinDialog extends StatefulWidget {
  final String name;
  const _PinDialog(this.name);

  @override
  State<_PinDialog> createState() => _PinDialogState();
}

class _PinDialogState extends State<_PinDialog> {
  final _pin = TextEditingController();

  @override
  void dispose() {
    _pin.dispose();
    super.dispose();
  }

  void _submit() {
    if (_pin.text.length == 6) Navigator.pop(context, _pin.text);
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    scrollable: true,
    title: Text('Enroll ${widget.name}'),
    content: TextField(
      key: const Key('admin-pin'),
      controller: _pin,
      autofocus: true,
      obscureText: true,
      keyboardType: TextInputType.number,
      inputFormatters: [FilteringTextInputFormatter.digitsOnly],
      maxLength: 6,
      decoration: const InputDecoration(labelText: 'Admin PIN', border: OutlineInputBorder()),
      onChanged: (_) => setState(() {}),
      onSubmitted: (_) => _submit(),
    ),
    actions: [
      TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
      FilledButton(onPressed: _pin.text.length == 6 ? _submit : null, child: const Text('Continue')),
    ],
  );
}
