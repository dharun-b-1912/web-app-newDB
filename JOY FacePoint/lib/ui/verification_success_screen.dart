import 'dart:async';

import 'package:flutter/material.dart';

import '../core/models/terminal_models.dart';
import '../core/services/identity_check.dart';
import 'brand.dart';
import 'motion.dart';
import 'theme.dart';

/// Screen 20, route `/verification-success`. Says who was matched and records the punch only when asked.
///
/// A match is not attendance: nothing is recorded until the button is pressed.
class VerificationSuccessScreen extends StatefulWidget {
  /// Chosen on the idle screen before the scan.
  final AttendanceAction action;
  final String organization;
  final String location;
  final String terminal;
  final bool preview;

  /// Null when no match is held.
  final VerifiedPerson? person;
  final Future<ScanResult> Function() record;
  final void Function(ScanResult result) onRecorded;
  final VoidCallback onRetry;
  final VoidCallback onCancel;

  /// Preview only: shows the offline result.
  final VoidCallback? onPreviewOffline;

  const VerificationSuccessScreen({
    super.key,
    required this.action,
    required this.organization,
    required this.location,
    required this.terminal,
    required this.preview,
    required this.person,
    required this.record,
    required this.onRecorded,
    required this.onRetry,
    required this.onCancel,
    this.onPreviewOffline,
  });

  @override
  State<VerificationSuccessScreen> createState() => _VerificationSuccessScreenState();
}

class _VerificationSuccessScreenState extends State<VerificationSuccessScreen> {
  static const _idleLimit = Duration(seconds: 45);

  /// Kept from the first build: recording uses the match up, and a rebuild must not blank the screen.
  VerifiedPerson? _person;
  String? _error;
  bool _busy = false;
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    _person = widget.person;
    final person = _person;
    if (person == null) {
      _fail('Identity verification could not be confirmed.');
    } else if (!widget.preview) {
      _timer = Timer(person.remaining, () => setState(() => _fail('Your verification session has expired.')));
    } else {
      _timer = Timer(_idleLimit, widget.onCancel);
    }
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  /// Takes the person off the screen; an abandoned kiosk then goes back to idle.
  void _fail(String message) {
    _error = message;
    _person = null;
    _timer?.cancel();
    _timer = Timer(_idleLimit, widget.onCancel);
  }

  Future<void> _submit() async {
    if (_busy) return;
    _timer?.cancel();
    setState(() => _busy = true);
    try {
      final result = await widget.record();
      if (mounted) widget.onRecorded(result);
    } catch (_) {
      if (mounted) setState(() => _fail('Unable to continue attendance processing.'));
    }
  }

  Widget _card(List<Widget> children) => Container(
    width: double.infinity,
    margin: const EdgeInsets.only(top: 12),
    padding: const EdgeInsets.all(14),
    decoration: BoxDecoration(
      color: FacePointColors.navy2,
      borderRadius: BorderRadius.circular(16),
      border: Border.all(color: Colors.white12),
    ),
    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: children),
  );

  Widget _row(String label, String value) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 2),
    child: Row(
      children: [
        SizedBox(
          width: 96,
          child: Text(label, style: const TextStyle(color: FacePointColors.supporting, fontSize: 13)),
        ),
        Expanded(
          child: Text(value, style: const TextStyle(color: Colors.white, fontSize: 13.5)),
        ),
      ],
    ),
  );

  List<Widget> _details(VerifiedPerson person) => [
    Entrance(
      scaleFrom: 0.6,
      duration: const Duration(milliseconds: 500),
      child: const Icon(Icons.check_circle, color: FacePointColors.success, size: 84),
    ),
    const SizedBox(height: 8),
    const Text(
      'Identity Matched',
      textAlign: TextAlign.center,
      style: TextStyle(color: Colors.white, fontSize: 24, fontWeight: FontWeight.w800),
    ),
    const Text(
      'Matched on this device · not verified by the server',
      textAlign: TextAlign.center,
      style: TextStyle(color: FacePointColors.warning, fontSize: 12.5),
    ),
    Entrance(
      index: 1,
      child: _card([
        Semantics(
          liveRegion: true,
          child: Text(
            'Welcome, ${person.name}',
            style: const TextStyle(color: Colors.white, fontSize: 19, fontWeight: FontWeight.w700),
          ),
        ),
        const SizedBox(height: 8),
        _row('Employee ID', person.code),
        if (person.shift.isNotEmpty) _row('Shift', person.shift),
        _row('Organization', widget.organization),
        _row('Factory', widget.location),
        _row('Kiosk', widget.terminal),
      ]),
    ),
    Entrance(
      index: 2,
      child: _card([
        Text(
          'Ready to ${widget.action.label}',
          style: const TextStyle(color: Colors.white, fontSize: 17, fontWeight: FontWeight.w700),
        ),
        const SizedBox(height: 4),
        const Text(
          'This kiosk cannot see your attendance status. Check that this is what you want.',
          style: TextStyle(color: FacePointColors.supporting, fontSize: 13),
        ),
        if (person.earlier != null) ...[
          const SizedBox(height: 8),
          Text(
            'Already on this terminal today: ${person.earlier}',
            style: const TextStyle(color: FacePointColors.warning, fontSize: 13.5),
          ),
        ],
      ]),
    ),
  ];

  @override
  Widget build(BuildContext context) {
    final person = _person;
    return PopScope(
      canPop: !_busy,
      child: Scaffold(
        backgroundColor: FacePointColors.navy,
        body: SafeArea(
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 520),
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  children: [
                    const FaceMark(size: 30, color: FacePointColors.cyan),
                    Expanded(
                      child: Center(
                        child: SingleChildScrollView(
                          child: Column(
                            children: person != null
                                ? _details(person)
                                : [
                                    const Icon(Icons.gpp_maybe_outlined, color: FacePointColors.warning, size: 56),
                                    const SizedBox(height: 12),
                                    Semantics(
                                      liveRegion: true,
                                      child: Text(
                                        _error ?? '',
                                        textAlign: TextAlign.center,
                                        style: const TextStyle(color: Colors.white, fontSize: 18),
                                      ),
                                    ),
                                  ],
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(height: 10),
                    SizedBox(
                      width: double.infinity,
                      height: 54,
                      child: FilledButton(
                        onPressed: _busy ? null : (person == null ? widget.onRetry : _submit),
                        child: _busy
                            ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5))
                            : Text(person == null ? 'Scan Again' : 'Continue to ${widget.action.label}'),
                      ),
                    ),
                    if (widget.preview && widget.onPreviewOffline != null)
                      TextButton(onPressed: widget.onPreviewOffline, child: const Text('Preview offline result')),
                    TextButton(
                      onPressed: _busy ? null : widget.onCancel,
                      style: TextButton.styleFrom(foregroundColor: Colors.white),
                      child: const Text('Cancel and Return to Kiosk'),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
