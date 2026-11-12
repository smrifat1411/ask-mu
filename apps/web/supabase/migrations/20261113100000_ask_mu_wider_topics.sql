-- Batch 15: two question topics for the rest of the university's public pages, so an
-- admin can file an unanswered question under them. The list matches TOPICS in text.py.
alter table public.chat_unanswered
  drop constraint chat_unanswered_assigned_topic_check;

alter table public.chat_unanswered
  add constraint chat_unanswered_assigned_topic_check check (assigned_topic in (
    'routine_today', 'next_class', 'class_room', 'teacher_schedule', 'free_room',
    'exam_date', 'exam_seat', 'academic_calendar', 'next_bus', 'live_bus', 'bus_route',
    'latest_notice', 'notice_search', 'programmes', 'eligibility', 'fees', 'scholarship',
    'admission_steps', 'admission_deadline', 'certificate', 'transcript', 'one_stop',
    'library', 'career', 'about_university', 'clubs', 'find_teacher', 'find_office',
    'greeting', 'thanks', 'bot_identity', 'out_of_scope'
  ));
