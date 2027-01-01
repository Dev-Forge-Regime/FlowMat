package org.myweb.flowmat.domain.user.application;

import java.util.Collection;
import java.util.Map;
import java.util.Optional;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.user.application.publicapi.UserQuery;
import org.myweb.flowmat.domain.user.application.publicapi.UserView;
import org.myweb.flowmat.domain.user.domain.entity.User;
import org.myweb.flowmat.domain.user.repository.UserRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class UserQueryImpl implements UserQuery {

    private final UserRepository userRepository;

    @Override
    public Optional<UserView> findByEmail(String email) {
        return userRepository.findByUserEmail(email).map(UserQueryImpl::view);
    }

    @Override
    public Optional<UserView> findById(String userId) {
        return userRepository.findByUserId(userId).map(UserQueryImpl::view);
    }

    @Override
    public Map<String, String> namesOf(Collection<String> userIds) {
        return userIds.isEmpty() ? Map.of() : userRepository.findAllByUserIdIn(userIds).stream()
            .filter(user -> !"withdrawn".equalsIgnoreCase(user.getUserStatus()) && !"Y".equalsIgnoreCase(user.getDeleteYn()))
            .collect(Collectors.toMap(User::getUserId, User::getUserName));
    }

    private static UserView view(User user) {
        return new UserView(user.getUserId(), user.getUserEmail(), user.getUserName());
    }
}
