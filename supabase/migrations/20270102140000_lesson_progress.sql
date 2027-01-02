-- Séance « professeur particulier » : plan, explications et avancement.
-- NULL pour les cours créés avant ce mode : ils gardent leur fonctionnement.
ALTER TABLE public.study_sessions ADD COLUMN IF NOT EXISTS lesson jsonb;

-- Barème : 1 point du premier coup, 0,5 au deuxième essai, 0 sinon.
-- Le score enregistré vient toujours de ce calcul, jamais d'un texte de l'IA.
CREATE OR REPLACE FUNCTION public.score_lesson_session()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_total integer := 0;
  v_points numeric := 0;
BEGIN
  IF NEW.lesson IS NULL THEN RETURN NEW; END IF;
  IF jsonb_typeof(NEW.questions) = 'array' THEN
    SELECT count(*), COALESCE(sum(CASE
      WHEN q -> 'correct' IS DISTINCT FROM 'true'::jsonb THEN 0
      WHEN COALESCE(q ->> 'tries', '0') = '0' THEN 1
      WHEN q ->> 'tries' = '1' THEN 0.5
      ELSE 0 END), 0)
    INTO v_total, v_points
    FROM jsonb_array_elements(NEW.questions) AS q;
  END IF;
  NEW.question_count := v_total;
  NEW.score_points := v_points;
  IF NEW.session_status = 'completed' THEN
    NEW.final_score := CASE WHEN v_total > 0 THEN round(v_points / v_total * 100) END;
  ELSIF TG_OP = 'UPDATE' THEN
    NEW.final_score := OLD.final_score;
  ELSE
    NEW.final_score := NULL;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.score_lesson_session() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS score_lesson_session ON public.study_sessions;
CREATE TRIGGER score_lesson_session
BEFORE INSERT OR UPDATE ON public.study_sessions
FOR EACH ROW EXECUTE FUNCTION public.score_lesson_session();
