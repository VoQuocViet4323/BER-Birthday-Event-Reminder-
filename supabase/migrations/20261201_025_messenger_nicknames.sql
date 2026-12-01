-- ============================================================================
-- MIGRATION 025: CƠ CHẾ ĐẶT BIỆT DANH CHO 1 PHÍA HOẶC CẢ 2 PHÍA (MESSENGER)
-- - 1 phía (one_side): Chỉ người đặt nhìn thấy biệt danh này, đối phương không thấy
-- - 2 phía (both_sides): Đồng bộ Realtime để cả hai phía cùng nhìn thấy
-- ============================================================================

-- 1. Thêm 2 cột JSONB lưu biệt danh vào bảng public.friendships
ALTER TABLE public.friendships
    ADD COLUMN IF NOT EXISTS shared_nicknames JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS private_nicknames JSONB NOT NULL DEFAULT '{}'::jsonb;

-- 2. RPC Đặt / Xóa biệt danh cho 1 phía hoặc cả 2 phía
DROP FUNCTION IF EXISTS public.set_chat_nickname(UUID, UUID, TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.set_chat_nickname(
    p_friendship_id UUID,
    p_target_user_id UUID,
    p_nickname TEXT,
    p_scope TEXT DEFAULT 'one_side'
)
RETURNS JSONB AS $$
DECLARE
    v_me UUID := auth.uid();
    v_row public.friendships%ROWTYPE;
    v_clean TEXT := TRIM(COALESCE(p_nickname, ''));
    v_scope TEXT := LOWER(TRIM(COALESCE(p_scope, 'one_side')));
    v_shared JSONB;
    v_private JSONB;
    v_my_private JSONB;
BEGIN
    IF v_me IS NULL THEN
        RETURN jsonb_build_object('success', false, 'message', 'Bạn chưa đăng nhập.');
    END IF;

    IF v_scope NOT IN ('one_side', 'both_sides') THEN
        RETURN jsonb_build_object('success', false, 'message', 'Phạm vi đặt biệt danh không hợp lệ.');
    END IF;

    IF char_length(v_clean) > 40 THEN
        RETURN jsonb_build_object('success', false, 'message', 'Biệt danh tối đa 40 ký tự.');
    END IF;

    SELECT * INTO v_row FROM public.friendships WHERE id = p_friendship_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'message', 'Không tìm thấy cuộc trò chuyện.');
    END IF;

    IF v_row.status <> 'accepted' THEN
        RETURN jsonb_build_object('success', false, 'message', 'Chỉ có thể đặt biệt danh khi hai bạn đã là bạn bè.');
    END IF;

    IF v_row.requester_id <> v_me AND v_row.addressee_id <> v_me THEN
        RETURN jsonb_build_object('success', false, 'message', 'Bạn không có quyền chỉnh sửa biệt danh trong đoạn chat này.');
    END IF;

    IF p_target_user_id <> v_row.requester_id AND p_target_user_id <> v_row.addressee_id THEN
        RETURN jsonb_build_object('success', false, 'message', 'Người được đặt biệt danh không thuộc đoạn chat này.');
    END IF;

    v_shared := COALESCE(v_row.shared_nicknames, '{}'::jsonb);
    v_private := COALESCE(v_row.private_nicknames, '{}'::jsonb);
    v_my_private := COALESCE(v_private -> v_me::text, '{}'::jsonb);

    IF v_scope = 'both_sides' THEN
        IF v_clean = '' THEN
            v_shared := v_shared - p_target_user_id::text;
        ELSE
            v_shared := jsonb_set(v_shared, ARRAY[p_target_user_id::text], to_jsonb(v_clean), true);
            -- Gỡ biệt danh riêng cũ (nếu có) của người đặt để biệt danh chung mới hiển thị ngay lập tức
            v_my_private := v_my_private - p_target_user_id::text;
            v_private := jsonb_set(v_private, ARRAY[v_me::text], v_my_private, true);
        END IF;
    ELSE
        -- Chế độ 1 phía: chỉ lưu riêng cho v_me
        IF v_clean = '' THEN
            v_my_private := v_my_private - p_target_user_id::text;
        ELSE
            v_my_private := jsonb_set(v_my_private, ARRAY[p_target_user_id::text], to_jsonb(v_clean), true);
        END IF;
        v_private := jsonb_set(v_private, ARRAY[v_me::text], v_my_private, true);
    END IF;

    UPDATE public.friendships
    SET
        shared_nicknames = v_shared,
        private_nicknames = v_private,
        updated_at = now()
    WHERE id = p_friendship_id
    RETURNING * INTO v_row;

    RETURN jsonb_build_object(
        'success', true,
        'scope', v_scope,
        'nickname', NULLIF(v_clean, ''),
        'shared_nicknames', v_row.shared_nicknames,
        'private_nicknames', v_row.private_nicknames
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

GRANT EXECUTE ON FUNCTION public.set_chat_nickname(UUID, UUID, TEXT, TEXT) TO authenticated, service_role;

-- 3. Cập nhật get_my_friend_network() để trả về tên hiển thị đã áp dụng biệt danh (ưu tiên: 1 phía -> 2 phía -> tên gốc)
DROP FUNCTION IF EXISTS public.get_my_friend_network();
CREATE OR REPLACE FUNCTION public.get_my_friend_network()
RETURNS TABLE (
    friendship_id UUID,
    status TEXT,
    requester_id UUID,
    addressee_id UUID,
    created_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ,
    friend_id UUID,
    display_name TEXT,
    original_display_name TEXT,
    friend_nickname_private TEXT,
    friend_nickname_shared TEXT,
    my_nickname_shared TEXT,
    avatar_url TEXT,
    email TEXT,
    friend_code TEXT,
    last_seen_at TIMESTAMPTZ,
    last_message_content TEXT,
    last_message_image_url TEXT,
    last_message_sender_id UUID,
    last_message_at TIMESTAMPTZ,
    last_reaction_emoji TEXT,
    last_reaction_by UUID,
    last_reaction_target_sender_id UUID,
    last_reaction_at TIMESTAMPTZ,
    unread_count BIGINT
) AS $$
DECLARE
    v_me UUID := auth.uid();
BEGIN
    IF v_me IS NULL THEN
        RETURN;
    END IF;

    RETURN QUERY
    SELECT
        f.id AS friendship_id,
        f.status,
        f.requester_id,
        f.addressee_id,
        f.created_at,
        f.updated_at,
        p.id AS friend_id,
        COALESCE(
            NULLIF(TRIM(COALESCE(f.private_nicknames -> v_me::text ->> p.id::text, '')), ''),
            NULLIF(TRIM(COALESCE(f.shared_nicknames ->> p.id::text, '')), ''),
            NULLIF(TRIM(p.display_name), ''),
            NULLIF(TRIM(p.username), ''),
            split_part(COALESCE(p.email, u.email, ''), '@', 1),
            'Người dùng'
        ) AS display_name,
        COALESCE(
            NULLIF(TRIM(p.display_name), ''),
            NULLIF(TRIM(p.username), ''),
            split_part(COALESCE(p.email, u.email, ''), '@', 1),
            'Người dùng'
        ) AS original_display_name,
        NULLIF(TRIM(COALESCE(f.private_nicknames -> v_me::text ->> p.id::text, '')), '') AS friend_nickname_private,
        NULLIF(TRIM(COALESCE(f.shared_nicknames ->> p.id::text, '')), '') AS friend_nickname_shared,
        NULLIF(TRIM(COALESCE(f.shared_nicknames ->> v_me::text, '')), '') AS my_nickname_shared,
        p.avatar_url,
        COALESCE(p.email, u.email) AS email,
        COALESCE(p.friend_code, public.generate_fixed_friend_code(p.id)) AS friend_code,
        p.last_seen_at,
        CASE WHEN lm.is_recalled THEN 'Tin nhắn đã được thu hồi' ELSE lm.content END AS last_message_content,
        CASE WHEN lm.is_recalled THEN NULL ELSE lm.image_url END AS last_message_image_url,
        lm.sender_id AS last_message_sender_id,
        lm.created_at AS last_message_at,
        lr.last_reaction_emoji,
        lr.last_reaction_by,
        lr.sender_id AS last_reaction_target_sender_id,
        lr.last_reaction_at,
        COALESCE(uc.cnt, 0) AS unread_count
    FROM public.friendships f
    JOIN public.profiles p
        ON p.id = CASE WHEN f.requester_id = v_me THEN f.addressee_id ELSE f.requester_id END
    LEFT JOIN auth.users u ON u.id = p.id
    LEFT JOIN LATERAL (
        SELECT m.content, m.image_url, m.sender_id, m.created_at, m.is_recalled
        FROM public.messages m
        WHERE ((m.sender_id = v_me AND m.receiver_id = p.id)
            OR (m.sender_id = p.id AND m.receiver_id = v_me))
          AND NOT (v_me = ANY(COALESCE(m.hidden_for_user_ids, '{}'::uuid[])))
        ORDER BY m.created_at DESC
        LIMIT 1
    ) lm ON true
    LEFT JOIN LATERAL (
        SELECT m.last_reaction_emoji, m.last_reaction_by, m.sender_id, m.last_reaction_at
        FROM public.messages m
        WHERE ((m.sender_id = v_me AND m.receiver_id = p.id)
            OR (m.sender_id = p.id AND m.receiver_id = v_me))
          AND m.is_recalled = false
          AND m.last_reaction_at IS NOT NULL
          AND m.last_reaction_emoji IS NOT NULL
          AND NOT (v_me = ANY(COALESCE(m.hidden_for_user_ids, '{}'::uuid[])))
        ORDER BY m.last_reaction_at DESC
        LIMIT 1
    ) lr ON true
    LEFT JOIN LATERAL (
        SELECT COUNT(*)::BIGINT AS cnt
        FROM public.messages m
        WHERE m.sender_id = p.id
          AND m.receiver_id = v_me
          AND m.is_read = false
          AND m.is_recalled = false
          AND NOT (v_me = ANY(COALESCE(m.hidden_for_user_ids, '{}'::uuid[])))
    ) uc ON true
    WHERE f.requester_id = v_me OR f.addressee_id = v_me
    ORDER BY GREATEST(
        COALESCE(lm.created_at, f.updated_at, f.created_at),
        COALESCE(lr.last_reaction_at, f.updated_at, f.created_at)
    ) DESC;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth;

GRANT EXECUTE ON FUNCTION public.get_my_friend_network() TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
