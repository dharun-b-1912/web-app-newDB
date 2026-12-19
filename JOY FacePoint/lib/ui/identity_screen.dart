import 'dart:async';

import 'package:flutter/material.dart';

import '../core/services/identity_check.dart';
import 'brand.dart';
import 'motion.dart';
import 'theme.dart';

/// Screen 19, route `/identity-verification-progress`. Runs the match and says how it went.
///
/// Shows no name or employee number, and records no attendance.
class IdentityScreen extends StatefulWidget {
  final String action;
  final String location;

  /// No match is run; a labelled button stands in.
  final bool preview;
  final Future<Identification> Function() identify;
  final VoidCallback onAccepted;

  /// The face was compared and not accepted: Screen 27 takes over from here.
  final VoidCallback onMismatch;
  final VoidCallback onRetry;
  final VoidCallback onCancel;

  const IdentityScreen({
    super.key,
    required this.action,
    required this.location,
    required this.preview,
    required this.identify,
    required this.onAccepted,
    required this.onMismatch,
    required this.onRetry,
    required this.onCancel,
  });

  @override
  State<IdentityScreen> createState() => _IdentityScreenState();
}

class _IdentityScreenState extends State<IdentityScreen> {
  static const _idleLimit = Duration(seconds: 45);
  static const _hold = Duration(milliseconds: 800);

  IdentityStatus? _status;
  String? _detail;
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    if (widget.preview) {
      _timer = Timer(_idleLimit, widget.onCancel);
    } else {
      // After the first frame, so the processing state is what the person sees first.
      WidgetsBinding.instance.addPostFrameCallback((_) => _run());
    }
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  Future<void> _run() async {
    Identification? found;
    try {
      found = await widget.identify();
    } catch (_) {
      // Shown as a service problem below: a fault is not the person failing.
    }
    if (!mounted) return;
    final status = found?.status ?? IdentityStatus.unavailable;
    if (status == IdentityStatus.rejected || status == IdentityStatus.ambiguous) {
      widget.onMismatch();
      return;
    }
    setState(() {
      _status = status;
      _detail = found?.detail;
    });
    _timer = status == IdentityStatus.accepted ? Timer(_hold, widget.onAccepted) : Timer(_idleLimit, widget.onCancel);
  }

  bool get _failed => _status != null && _status != IdentityStatus.accepted;

  String get _title => switch (_status) {
    null => widget.preview ? 'Preview: no face is matched.' : 'Verifying your identity…',
    IdentityStatus.accepted => 'Identity matched on this device.',
    IdentityStatus.noLiveness => 'Liveness verification has not been confirmed.',
    IdentityStatus.expired => 'Your verification session has expired.',
    IdentityStatus.unavailable => 'Identity verification is temporarily unavailable.',
    IdentityStatus.noReference => 'An enrolled face reference could not be retrieved.',
    IdentityStatus.rejected => 'Your identity could not be verified.',
    IdentityStatus.ambiguous => 'We could not tell for certain who you are.',
  };

  String get _hint => switch (_status) {
    null || IdentityStatus.accepted => 'Please wait here.',
    IdentityStatus.noReference => 'Ask your administrator for help.',
    IdentityStatus.unavailable => _detail ?? 'Please try again.',
    IdentityStatus.rejected => 'Try again, or ask your administrator for help.',
    _ => 'Please scan again.',
  };

  Widget _face(Color color) => Container(
    width: 96,
    height: 96,
    alignment: Alignment.center,
    decoration: BoxDecoration(
      shape: BoxShape.circle,
      border: Border.all(color: color, width: 2),
    ),
    child: FaceMark(size: 52, color: color),
  );

  /// Two drawn faces, never a photograph or anyone's reference.
  Widget _illustration(Color color) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      _face(color),
      SizedBox(
        width: 70,
        child: _status == null && !widget.preview && !reducedMotion(context)
            ? LinearProgressIndicator(color: color, backgroundColor: Colors.white12)
            : Divider(color: color, thickness: 3),
      ),
      _face(color),
    ],
  );

  Widget _stage(String label, bool? passed) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 4),
    child: Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(
          passed == null ? Icons.hourglass_top : (passed ? Icons.check_circle : Icons.cancel),
          size: 18,
          color: passed == null ? FacePointColors.aiCyan : (passed ? FacePointColors.aiCyan : FacePointColors.error),
        ),
        const SizedBox(width: 8),
        Flexible(
          child: Text(label, style: const TextStyle(color: Colors.white70, fontSize: 13)),
        ),
      ],
    ),
  );

  @override
  Widget build(BuildContext context) {
    final color = switch (_status) {
      null => FacePointColors.aiCyan,
      IdentityStatus.accepted => FacePointColors.aiCyan,
      IdentityStatus.rejected => FacePointColors.error,
      _ => FacePointColors.warning,
    };
    final liveDone = !widget.preview && _status != IdentityStatus.noLiveness && _status != IdentityStatus.expired;
    return KioskScaffold(
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            children: [
              Row(
                children: [
                  const FaceMark(size: 32, color: FacePointColors.aiCyan),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      '${widget.location}\n${widget.action} · Step 3: identity',
                      style: const TextStyle(color: Colors.white70, fontSize: 12.5),
                    ),
                  ),
                  IconButton(
                    tooltip: 'Cancel verification',
                    onPressed: widget.onCancel,
                    icon: const Icon(Icons.close, color: Colors.white),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              const Text(
                'Identity Verification',
                textAlign: TextAlign.center,
                style: TextStyle(color: Colors.white, fontSize: 22, fontWeight: FontWeight.w800),
              ),
              const SizedBox(height: 6),
              const Text(
                'Matched on this device · not verified by the server',
                textAlign: TextAlign.center,
                style: TextStyle(color: FacePointColors.warning, fontSize: 12.5),
              ),
              Expanded(
                child: Center(
                  child: SingleChildScrollView(
                    child: Entrance(
                      child: Column(
                        children: [
                          FittedBox(child: _illustration(color)),
                          const SizedBox(height: 24),
                          Semantics(
                            liveRegion: true,
                            child: AnimatedSwitcher(
                              duration: reducedMotion(context) ? Duration.zero : const Duration(milliseconds: 250),
                              child: Text(
                                _title,
                                key: ValueKey(_title),
                                textAlign: TextAlign.center,
                                style: const TextStyle(color: Colors.white, fontSize: 19, fontWeight: FontWeight.w700),
                              ),
                            ),
                          ),
                          const SizedBox(height: 8),
                          Text(
                            _hint,
                            textAlign: TextAlign.center,
                            style: const TextStyle(color: FacePointColors.darkSecondaryText, fontSize: 14),
                          ),
                          const SizedBox(height: 16),
                          if (liveDone) _stage('Liveness check passed on this device', true),
                          if (liveDone)
                            _stage(
                              'Comparing with staff enrolled on this terminal',
                              _status == null ? null : _status == IdentityStatus.accepted,
                            ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
              if (widget.preview) FilledButton(onPressed: widget.onAccepted, child: const Text('Continue (preview)')),
              if (_failed) ...[
                FilledButton(onPressed: widget.onRetry, child: const Text('Scan Again')),
                TextButton(
                  onPressed: widget.onCancel,
                  style: TextButton.styleFrom(foregroundColor: Colors.white),
                  child: const Text('Back to Start'),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
